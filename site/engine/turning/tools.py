"""Tool construction and outline geometry for LibLathe tools."""

import math

from liblathe.base.point import Point
from liblathe.base.segment import Segment
from liblathe.tool.drill import Drill
from liblathe.tool.tool import Tool

from .units import dimension


def segments(vertices):
    return [Segment(a, b) for a, b in zip(vertices, vertices[1:])]


def round_insert_corners(vertices, radius):
    corners = []
    for index, (x, z) in enumerate(vertices):
        ax, az = vertices[index - 1]
        bx, bz = vertices[(index + 1) % len(vertices)]
        incoming, outgoing = math.hypot(x - ax, z - az), math.hypot(bx - x, bz - z)
        ux, uz = (x - ax) / incoming, (z - az) / incoming
        vx, vz = (bx - x) / outgoing, (bz - z) / outgoing
        turn = math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)
        trim = radius * math.tan(abs(turn) / 2)
        start = (x - trim * ux, z - trim * uz)
        end = (x + trim * vx, z + trim * vz)
        signed_radius = math.copysign(radius, turn)
        centre = (start[0] - signed_radius * uz, start[1] + signed_radius * ux)
        corners.append((start, end, -math.tan(turn / 4), centre, trim, outgoing))

    edges = []
    for index, (start, end, bulge, _, trim, length) in enumerate(corners):
        next_start, _, _, _, next_trim, _ = corners[(index + 1) % len(corners)]
        if trim + next_trim >= length - 1e-6:
            raise ValueError("The nose radius is too large for this insert size. Choose a smaller nose radius.")
        edges.extend(((start, end, bulge), (end, next_start, 0)))
    return edges, corners[0][3]


# Included angle at the cutting corner of each supported ISO insert shape.
INSERT_TIP_ANGLES = {"C": 80, "D": 55, "S": 90, "T": 60, "V": 35}


def insert_vertices(shape, edge_length):
    """Corners of a polygonal insert, starting at the cutting corner at the origin."""
    tip = INSERT_TIP_ANGLES[shape]
    # The direction of each side, measured from +Z towards -X.
    angle = 270 - tip / 2
    turns = (0, 2 * tip) if shape == "T" else (0, tip, 180 - tip)
    vertices = [(0, 0)]
    for turn in turns:
        angle += turn
        x, z = vertices[-1]
        vertices.append((x - edge_length * math.sin(math.radians(angle)),
                         z + edge_length * math.cos(math.radians(angle))))
    return vertices


def compensated_insert(shape, edge_length, nose_radius, compensation, rotation):
    tip = (0, 0)
    if shape == "R":
        radius = edge_length / 2
        nose = centre = (0, radius)
        edges = [((radius, radius), (-radius, radius), 1), ((-radius, radius), (radius, radius), 1)]
    else:
        vertices = insert_vertices(shape, edge_length)
        radius = nose_radius
        centre = tuple(sum(axis) / len(vertices) for axis in zip(*vertices))
        if radius:
            edges, nose = round_insert_corners(vertices, radius)
        else:
            nose = tip
            edges = [(start, end, 0) for start, end in zip(vertices, vertices[1:] + vertices[:1])]

    angle = math.radians(rotation % 360)
    cos, sin = math.cos(angle), math.sin(angle)

    def rotate(point):
        x, z = point
        return (x * cos - z * sin, x * sin + z * cos)

    nx, nz = rotate(nose)
    # At axial/radial alignment use the front-post OD touch-off directions (-X, +Z).
    tangent = (nx + (radius if nx < -1e-12 else -radius),
               nz + (-radius if nz > 1e-12 else radius))
    references = {"tipTangent": tangent, "tip": tip, "tipCentre": (nx, nz),
                  "insertCentre": rotate(centre)}
    tx, tz = tangent

    def planning_point(point):
        x, z = rotate(point)
        return Point(x - tx, z - tz)

    # Plan all four references in the same frame so touch-off never moves the physical cut.
    tool = Tool()
    tool.set_tool_from_segments([
        Segment(planning_point(start), planning_point(end), bulge) for start, end, bulge in edges
    ])
    x, z = references[compensation]
    return tool, (x - tx, z - tz)


def make_tool(spec):
    if spec["kind"] == "drill":
        diameter = dimension(spec["diameter"], "Drill diameter", 0.1)
        length = dimension(spec["length"], "Drill length", 0.1)
        angle = spec.get("pointAngle")
        if type(angle) not in (int, float) or not 0 < angle < 180:
            raise ValueError("Drill point angle must be between 0 and 180 degrees.")
        return Drill(diameter, tip_angle=angle, length=length), (0, 0)
    if spec["kind"] == "groove":
        width = dimension(spec["width"], "Grooving / parting insert width", 0.1)
        reach = dimension(spec["reach"], "Grooving / parting insert reach", 0.1)
        nose_position = spec.get("nosePosition")
        front_offsets = {"left": 0, "neutral": width / 2, "right": width}
        if not isinstance(nose_position, str) or nose_position not in front_offsets:
            raise ValueError("Tool nose position must be Left, Neutral, or Right.")
        front = front_offsets[nose_position]
        back = front - width
        tool = Tool()
        tool.set_tool_from_segments(segments([
            Point(0, front), Point(reach, front), Point(reach, back),
            Point(0, back), Point(0, front),
        ]))
        return tool, (0, 0)
    if spec["kind"] == "thread":
        angle = spec.get("profileAngle")
        if type(angle) not in (int, float) or not 0 < angle < 180:
            raise ValueError("Threading insert profile angle must be between 0 and 180 degrees.")
        width = dimension(spec["width"], "Threading insert width", 0.1)
        tip_radius = dimension(spec["tipRadius"], "Threading insert tip radius", 0)
        half = math.radians(angle) / 2
        height = width / 2 / math.tan(half)
        vertices = [(0, 0), (height, width / 2), (height, -width / 2)]
        if tip_radius:
            try:
                edges, _ = round_insert_corners(vertices, tip_radius)
            except ValueError:
                raise ValueError("The tip radius is too large for this insert width.") from None
        else:
            edges = [(start, end, 0) for start, end in zip(vertices, vertices[1:] + vertices[:1])]
        # Shift so the rounded tip, not the sharp corner, touches the thread root.
        lift = tip_radius / math.sin(half) - tip_radius
        tool = Tool()
        tool.set_tool_from_segments([
            Segment(Point(sx - lift, sz), Point(ex - lift, ez), bulge) for (sx, sz), (ex, ez), bulge in edges
        ])
        return tool, (0, 0)
    shape = spec.get("shape")
    if shape != "R" and shape not in INSERT_TIP_ANGLES:
        raise ValueError("Choose a supported C, D, R, S, T or V insert.")
    edge_length = dimension(spec.get("edgeLength"), "Insert size", 0.1)
    nose_radius = dimension(spec.get("noseRadius"), "Nose radius", 0)
    rotation = spec.get("rotation")
    if type(rotation) not in (int, float) or not 0 <= rotation <= 360:
        raise ValueError("Tool rotation must be between 0 and 360 degrees.")
    compensation = spec.get("compensation")
    if compensation not in ("tipTangent", "tip", "tipCentre", "insertCentre"):
        raise ValueError("Choose Tip Tangent, Tip, Tip centre, or Insert centre compensation.")
    return compensated_insert(shape, edge_length, nose_radius, compensation, rotation)


def tool_outline(tool):
    outline = []
    for segment in tool.get_segmentgroup().getSegments():
        start, end = segment.start, segment.end
        # LibLathe uses clockwise-positive bulges in (X, Z).
        bulge = -segment.bulge
        if not bulge:
            outline.append((start.X, start.Z))
            continue
        theta = 4 * math.atan(bulge)
        chord = math.hypot(end.X - start.X, end.Z - start.Z)
        radius = chord * (1 + bulge * bulge) / (4 * abs(bulge))
        offset = chord * (1 - bulge * bulge) / (4 * bulge)
        centre_x = (start.X + end.X) / 2 - (end.Z - start.Z) * offset / chord
        centre_z = (start.Z + end.Z) / 2 + (end.X - start.X) * offset / chord
        angle = math.atan2(start.Z - centre_z, start.X - centre_x)
        max_step = 2 * math.acos(max(-1, min(1, 1 - 0.005 / radius)))
        count = max(1, math.ceil(abs(theta) / max_step))
        outline.extend(
            (
                centre_x + radius * math.cos(angle + theta * index / count),
                centre_z + radius * math.sin(angle + theta * index / count),
            )
            for index in range(count)
        )
    return outline


def outline_at_reference(outline, reference):
    dx, dz = reference
    return [(x - dx, z - dz) for x, z in outline]


def insert_preview_radius(spec):
    radii = []
    for mode in ("tip", "tipCentre", "insertCentre"):
        tool, reference = make_tool({**spec, "rotation": 0, "compensation": mode})
        outline = outline_at_reference(tool_outline(tool), reference)
        extent = max(math.hypot(x, z) for x, z in outline)
        if mode == "tipCentre":
            nose_radius = spec["edgeLength"] / 2 if spec["shape"] == "R" else spec["noseRadius"]
            # The tangent reference is at most sqrt(2) nose radii from the nose centre.
            extent += math.sqrt(2) * nose_radius
        radii.append(extent)
    return max(radii) + 0.005


def move_at_reference(move, reference):
    dx, dz = reference
    x0, z0 = move["start"]
    x1, z1 = move["end"]
    return {**move, "start": [x0 + dx, z0 + dz], "end": [x1 + dx, z1 + dz]}
