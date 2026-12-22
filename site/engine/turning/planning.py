"""Turning operations planned into LibLathe moves."""

import math

from liblathe.base.boundbox import BoundBox
from liblathe.base.point import Point
from liblathe.op.base import Direction, MachiningMode, RetractMode
from liblathe.op.chamfer import ChamferOP, ChamferPosition
from liblathe.op.drill import DrillOP
from liblathe.op.partoff import PartoffOP
from liblathe.op.profile import ProfileOP
from liblathe.op.rough import RoughOP
from liblathe.op.thread import ThreadOP

from .tools import make_tool, segments, tool_outline
from .units import dimension


OPERATION_TOOLS = {
    "roughing": ("insert", "groove"),
    "profiling": ("insert", "groove"),
    "drilling": ("drill",),
    "chamfer": ("insert", "groove"),
    "threading": ("thread",),
    "parting": ("groove",),
}

RETRACT_MODES = {
    "full": RetractMode.FULL_RETRACT,
    "partial": RetractMode.PARTIAL_RETRACT,
}


def plan(profile, operation, tool_spec, tool):
    kind = operation["kind"]
    if kind not in OPERATION_TOOLS:
        raise ValueError(f"Unsupported operation: {kind}.")
    if tool_spec["kind"] not in OPERATION_TOOLS[kind]:
        raise ValueError(f"Choose a compatible tool for {kind}.")
    feed = dimension(tool_spec["feed"], "Tool feed", 0.01, "mm/rev")
    if "surfaceSpeed" in tool_spec:
        if kind in ("drilling", "threading"):
            raise ValueError(f"{kind.capitalize()} requires a tool set to fixed RPM.")
        dimension(tool_spec["surfaceSpeed"], "Surface speed", 0.1, "m/min")
    else:
        dimension(tool_spec["spindleSpeed"], "Spindle speed", 1, "RPM")
    points = [Point(x, z) for x, z in profile["points"]]
    stock_radius = profile["stockRadius"]
    back = points[-1].Z
    containment_area = operation.get("containmentArea")

    if kind == "drilling":
        if not isinstance(containment_area, dict) or not all(
            type(containment_area.get(field)) in (int, float) and math.isfinite(containment_area[field])
            for field in ("back", "front")
        ):
            raise ValueError("Drilling containment needs finite Back Z and Front Z limits.")
        bottom, front = containment_area["back"], containment_area["front"]
        if front - bottom < 0.1 - 1e-9:
            raise ValueError("Keep Front Z at least 0.1 mm ahead of Back Z.")
        peck = dimension(operation["peckDepth"], "Peck depth", 0)
        clearance = dimension(operation["clearance"], "Drill clearance", 0.1)
        compensation = operation["tipCompensation"]
        if type(compensation) is not bool:
            raise ValueError("Drill point compensation must be enabled or disabled.")
        retract_mode = operation.get("retractMode")
        if not isinstance(retract_mode, str) or retract_mode not in RETRACT_MODES:
            raise ValueError("Choose a valid drill retract mode.")
        retract_settings = {"retract_mode": RETRACT_MODES[retract_mode]}
        if retract_mode == "full":
            retract_settings["reentry_gap_diameters"] = dimension(
                operation.get("reentryGapDiameters"),
                "Full-retract re-entry gap", 0.1, "drill diameters",
            )
        else:
            retract_settings["chip_break_retract_diameters"] = dimension(
                operation.get("chipBreakRetractDiameters"),
                "Partial-retract chip-break amount", 0.1, "drill diameters",
            )
        final_depth = bottom - (tool.point_length if compensation else 0)
        if Point(0, final_depth).Z < back:
            raise ValueError("Drill depth cannot extend past the back of the part.")
        if tool_spec["diameter"] > 2 * points[1].X:
            raise ValueError("Drill diameter cannot exceed the part's front diameter.")
        op = DrillOP()
        op.add_tool(tool)
        op.add_containment(BoundBox(Point(0, bottom), Point(0, front)))
        op.setParams({
            "peck_depth": peck, "clearance": clearance,
            "tip_compensation": compensation, "vfeed": feed, **retract_settings,
        })
        return op

    if kind == "chamfer":
        chamfer_size = dimension(operation["chamferSize"], "Chamfer size", 0.1)
        pass_offset = dimension(operation["passOffset"], "Pass offset", 0.1)
        index = operation["cornerIndex"]
        if type(index) is not int or not 0 < index < len(points) - 1:
            raise ValueError("Select one profile corner to chamfer.")
        section_corner = profile.get("sectionChamfers", {}).get(str(index))
        if section_corner is not None:
            # Replace only the selected chamfer's two endpoints with its original vertex.
            points[index:index + 2] = [Point(*section_corner)]
        corner = points[index]
        side = ChamferPosition(operation["chamferSide"])
        expected = ChamferPosition.BACK if points[index - 1].Z > corner.Z else ChamferPosition.FRONT
        if side != expected:
            raise ValueError("Select a corner on the chosen chamfer side.")
        if chamfer_size >= corner.X:
            raise ValueError("Chamfer size must not reach the spindle axis.")
        clearance = dimension(operation["clearance"], "Clearance", 0)
        tool_bounds = tool.get_segmentgroup().boundbox()
        radial = max(abs(tool_bounds.XMin), abs(tool_bounds.XMax)) + max(clearance, 0.01)
        axial = max(abs(tool_bounds.ZMin), abs(tool_bounds.ZMax)) + max(clearance, 0.01)
        low_z = corner.Z - chamfer_size if side == ChamferPosition.FRONT else corner.Z
        high_z = corner.Z if side == ChamferPosition.FRONT else corner.Z + chamfer_size
        op = ChamferOP()
        op.add_tool(tool)
        op.addPartSegments(segments(points))
        op.add_stock(BoundBox(Point(0, -profile["stockLength"]), Point(stock_radius, 0)))
        op.add_containment(BoundBox(
            Point(corner.X - chamfer_size - radial, low_z - axial),
            Point(corner.X + radial, high_z + axial),
        ))
        op.setParams({
            "chamfer_size": chamfer_size,
            "chamfer_position": side,
            "corner_indices": (index,),
            "direction": Direction.RADIAL,
            "pass_offset": pass_offset,
            "clearance": clearance,
            "hfeed": feed,
        })
        return op

    fields = ("back", "front", "inner", "outer")
    if not isinstance(containment_area, dict) or not all(
        type(containment_area.get(field)) in (int, float) and math.isfinite(containment_area[field])
        for field in fields
    ):
        raise ValueError("Containment needs four finite limits.")
    low_z, high_z, low_x, high_x = (containment_area[field] for field in fields)
    if (low_x < 0 or high_x - low_x < 0.1 - 1e-9
            or high_z - low_z < 0.1 - 1e-9):
        raise ValueError("Containment needs nonnegative radii and at least 0.1 mm of Z and radial span.")
    bounds = BoundBox(Point(low_x, low_z), Point(high_x, high_z))

    if kind == "threading":
        pitch = dimension(operation["pitch"], "Thread pitch", 0.1)
        pass_offset = dimension(operation["passOffset"], "Pass offset", 0.1)
        spring_passes = dimension(operation["springPasses"], "Spring passes", 0)
        if not float(spring_passes).is_integer():
            raise ValueError("Spring passes must be a whole number.")
        op = ThreadOP()
        op.add_tool(tool)
        op.addPartSegments(segments(points))
        op.add_stock(BoundBox(Point(0, -profile["stockLength"]), Point(stock_radius, 0)))
        op.add_containment(bounds)
        op.setParams({
            "pitch": pitch,
            "pass_offset": pass_offset,
            "spring_passes": int(spring_passes),
            "clearance": dimension(operation["clearance"], "Clearance", 0.1),
        })
        return op

    if kind == "parting":
        if not math.isclose(high_z - low_z, tool_spec["width"], rel_tol=0, abs_tol=1e-9):
            raise ValueError("Part-off containment must match the selected insert width.")
        peck_depth = dimension(operation["peckDepth"], "Peck depth", 0)
        retract_mode = operation.get("retractMode")
        if not isinstance(retract_mode, str) or retract_mode not in RETRACT_MODES:
            raise ValueError("Choose a valid part-off retract mode.")
        retract_settings = {"retract_mode": RETRACT_MODES[retract_mode]}
        if retract_mode == "full":
            retract_settings["reentry_gap_widths"] = dimension(
                operation.get("reentryGapWidths"),
                "Full-retract re-entry gap", 0.1, "tool widths",
            )
        else:
            retract_settings["chip_break_retract_widths"] = dimension(
                operation.get("chipBreakRetractWidths"),
                "Partial-retract chip-break amount", 0.1, "tool widths",
            )
        op = PartoffOP()
        op.add_tool(tool)
        op.addPartSegments(segments(points))
        op.add_stock(BoundBox(Point(0, -profile["stockLength"]), Point(stock_radius, 0)))
        op.add_containment(bounds)
        op.setParams({
            "peck_depth": peck_depth,
            "clearance": dimension(operation["clearance"], "Clearance", 0),
            "hfeed": feed,
            **retract_settings,
        })
        return op

    op = ProfileOP() if kind == "profiling" else RoughOP()
    direction = operation.get("direction")
    if direction not in ("-Z", "+Z", "Radial"):
        raise ValueError(f"Choose a valid {kind} direction.")
    op.direction = Direction(direction)
    op.add_tool(tool)
    if internal_mode(operation):
        bore = profile.get("bore")
        if not bore:
            raise ValueError("Internal machining needs a bore open at the part front.")
        op.mode = MachiningMode.INTERNAL
        op.addPartSegments(segments([Point(x, z) for x, z in bore]))
    else:
        op.addPartSegments(segments(points))
    op.add_stock(BoundBox(Point(0, -profile["stockLength"]), Point(stock_radius, 0)))
    settings = {
        "pass_offset": dimension(operation["passOffset"], "Pass offset", 0.1),
        "stock_to_leave": dimension(operation["stockToLeave"], "Stock to leave", 0),
        "clearance": dimension(operation["clearance"], "Clearance", 0),
        "hfeed": feed,
    }
    op.add_containment(bounds)
    allow_grooving = operation["allowGrooving"]
    if type(allow_grooving) is not bool:
        raise ValueError("Allow grooving must be enabled or disabled.")
    settings["allow_grooving"] = allow_grooving
    if kind == "profiling":
        settings["finish_passes"] = dimension(operation["finishPasses"], "Finish passes", 1)
        if not float(settings["finish_passes"]).is_integer():
            raise ValueError("Finish passes must be a whole number.")
        settings["finish_passes"] = int(settings["finish_passes"])
    else:
        settings["stock_to_leave"] = dimension(operation["stockToLeave"], "Stock to leave", 0)
    op.setParams(settings)
    return op


def spindle_rpm(tool_spec, radius):
    if "surfaceSpeed" not in tool_spec:
        return tool_spec["spindleSpeed"]
    # Estimate at the move's mid radius; CSS is capped by the maximum spindle speed or a 0.5 mm radius.
    rpm = 1000 * tool_spec["surfaceSpeed"] / (2 * math.pi * max(radius, 0.5))
    maximum = tool_spec.get("maxSpindleSpeed")
    return min(rpm, maximum) if type(maximum) is int and maximum >= 1 else rpm


def internal_mode(operation):
    if operation["kind"] not in ("roughing", "profiling"):
        return False
    mode = operation.get("machiningMode")
    if mode not in ("external", "internal"):
        raise ValueError("Choose External or Internal machining mode.")
    return mode == "internal"


def operation_result(profile, operation, tool_spec):
    tool, reference = make_tool(tool_spec)
    if internal_mode(operation):
        outline = tool_outline(tool)
        if sum(x for x, _ in outline) / len(outline) > 0:
            raise ValueError("Internal machining needs a boring tool. Rotate the insert so it points toward the axis.")
    dx, _ = reference
    commands = plan(profile, operation, tool_spec, tool).getGCode()
    moves = []
    motions = []
    estimated_cutting_seconds = 0.0
    feed = dimension(tool_spec["feed"], "Tool feed", 0.01, "mm/rev")
    previous = None
    for command in commands:
        kind = command.get_movement()
        if kind in ("G18", "G90", "G7", "G8"):
            continue
        if kind not in ("G0", "G1", "G33"):
            raise ValueError(f"Prototype cannot preview {kind} motion.")
        params = command.getParams()
        current = [params["X"], params["Z"]]
        motions.append((kind, params))
        if previous is not None and current != previous:
            cutting_seconds = 0.0
            move = {"start": previous, "end": current, "rapid": kind == "G0"}
            if kind == "G1":
                radius = abs((current[0] + previous[0]) / 2 + dx)
                cutting_seconds = math.hypot(
                    (current[0] - previous[0]), current[1] - previous[1]
                ) * 60 / (feed * spindle_rpm(tool_spec, radius))
            elif kind == "G33":
                pitch = dimension(params.get("K"), "Thread pitch", 0.1)
                move["pitch"] = pitch
                spindle_speed = dimension(tool_spec["spindleSpeed"], "Spindle speed", 1, "RPM")
                cutting_seconds = abs(current[1] - previous[1]) * 60 / (pitch * spindle_speed)
            estimated_cutting_seconds += cutting_seconds
            move["cuttingSeconds"] = cutting_seconds
            moves.append(move)
        previous = current
    if not any(not move["rapid"] for move in moves):
        raise ValueError(f"This setup produced no {operation['kind']} moves.")
    return {
        "moves": moves,
        "motions": motions,
        "tool": tool_outline(tool),
        "reference": reference,
        "estimatedCuttingSeconds": estimated_cutting_seconds,
    }
