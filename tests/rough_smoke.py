import json
from math import isclose
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "site" / "engine"))
from turning import turning_preview as engine_preview
from turning.post import postprocessor_settings, turning_program


presets = json.loads((Path(__file__).resolve().parents[1] / "site/data/postprocessor-presets.json").read_text())


def turning_preview(payload, on_progress=None, stock_cache=None):
    job = json.loads(payload)
    post = job.get("postprocessor")
    if isinstance(post, dict):
        preset = next(item for item in presets["profiles"] if item["id"].split("-")[0] == post["controller"])
        overrides = preset["dialect"]
        dialect = {**presets["dialect"], **overrides}
        dialect["annotations"] = {**presets["dialect"]["annotations"], **overrides.get("annotations", {})}
        job["postprocessor"] = {"units": "mm", "feedMode": "per-revolution", "dialect": dialect, **post}
    return engine_preview(json.dumps(job), on_progress, stock_cache)


profile = {
    "points": [[0, 0], [10, 0], [10, -18], [13, -18], [16, -30], [16, -54], [0, -54]],
    "stockRadius": 20,
    "stockLength": 80,
    "originZ": 0,
}
turning_area = {"back": -54, "front": 2, "inner": 10, "outer": 20}
insert = {"kind": "insert", "number": 1, "shape": "D", "edgeLength": 6.35, "noseRadius": 0.4, "rotation": 0,
          "compensation": "tipTangent", "feed": 100, "spindleSpeed": 1200, "name": "Turning insert"}
drill = {"kind": "drill", "number": 2, "diameter": 5, "length": 50, "name": "Twist drill",
         "pointAngle": 118, "feed": 50, "spindleSpeed": 800}
grooving_tool = {"kind": "groove", "number": 3, "width": 2, "reach": 12,
                 "nosePosition": "left", "feed": 100, "spindleSpeed": 1200, "name": "Grooving tool"}
linuxcnc = {"controller": "linuxcnc", "xMode": "diameter", "preambleGcode": presets["startGcode"], "postambleGcode": ""}
job = {"profile": profile, "postprocessor": linuxcnc, "previewOnly": False}
roughing = {
    "kind": "roughing", "machiningMode": "external", "direction": "-Z", "passOffset": 1.5, "stockToLeave": 0.2,
    "clearance": 3, "allowGrooving": False, "containmentArea": turning_area, "coolantMode": "off",
}
drill_settings = {
    "tipCompensation": False, "retractMode": "full", "reentryGapDiameters": 1, "chipBreakRetractDiameters": 1,
}


def outline(tool):
    return json.loads(turning_preview(json.dumps({"toolGeometry": tool})))["outline"]


assert outline({**insert, "rotation": 90}) != outline(insert)
for tool in (insert, {**insert, "shape": "R", "edgeLength": 6}):
    radii = []
    for angle in (0, 45, 90, 225):
        for mode in ("tipTangent", "tip", "tipCentre", "insertCentre"):
            result = json.loads(turning_preview(json.dumps({
                "toolGeometry": {**tool, "rotation": angle, "compensation": mode},
            })))
            radii.append(result["previewRadius"])
            assert all((x * x + z * z) ** 0.5 <= result["previewRadius"] + 1e-6
                       for x, z in result["outline"])
    assert max(radii) - min(radii) < 1e-9
assert outline({**drill, "pointAngle": 90})[1][1] > outline(drill)[1][1]


def preview(kind, part=profile, tool=insert, *, feed=None, postprocessor=linuxcnc, **settings):
    operation = {"kind": kind, "clearance": 3, "coolantMode": "off"}
    if kind in ("roughing", "profiling"):
        operation.update(roughing, kind=kind)
    if kind == "profiling":
        operation.update(stockToLeave=0, finishPasses=1)
    if kind == "drilling":
        operation.update(drill_settings)
    if kind == "parting":
        operation.update(retractMode="full", reentryGapWidths=1, chipBreakRetractWidths=1)
    operation.update(settings)
    if feed is not None:
        tool = {**tool, "feed": feed}
    return json.loads(turning_preview(json.dumps({
        **job, "profile": part, "postprocessor": postprocessor,
        "operations": [{"name": kind.capitalize(), "operation": operation, "tool": tool}],
    })))


result = preview("roughing")
assert any(not move["rapid"] for move in result["moves"])
assert any(move["rapid"] for move in result["moves"])
positive_z_roughing = preview("roughing", direction="+Z")
assert any(not move["rapid"] for move in positive_z_roughing["moves"])
assert positive_z_roughing["moves"] != result["moves"]
bored = {**profile, "bore": [[6, 0], [6, -12], [4, -12], [4, -20], [0, -20]]}
for kind in ("roughing", "profiling"):
    internal = preview(kind, bored, {**insert, "edgeLength": 3.97, "noseRadius": 0.2, "rotation": 135}, machiningMode="internal",
                       containmentArea={"back": -20, "front": 2, "inner": 0, "outer": 6})
    cuts = [move for move in internal["moves"] if not move["rapid"]]
    assert cuts and max(max(m["start"][0], m["end"][0]) for m in cuts) <= 6 + 1e-6
    assert internal["frames"][-1]["remainingArea"] < internal["frames"][0]["remainingArea"]
assert result["gcode"].splitlines()[:8] == [
    "M5 (Stop spindle)", "M9 (Coolant off)",
    "G21 (Units: millimeters)", "G18 (Select XZ plane)", "G90 (Absolute positioning)",
    "G95 (Feed per revolution)", "G54 (Work coordinate system 1)", "G7 (Diameter mode)",
]
assert result["gcode"].splitlines()[8:12] == [
    "(Roughing)", "(Tool T1: Turning insert)", "T1 M6 (Change to tool 1)",
    "G97 S1200 M3 (Start spindle clockwise at a fixed 1200 RPM)",
]
assert any(line.startswith("G1 X") and " F" in line for line in result["gcode"].splitlines())
assert result["gcode"].splitlines()[-3:] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "M30 (End program and rewind)",
]
assert result["estimatedCuttingSeconds"] > 0
assert isclose(
    result["estimatedCuttingSeconds"],
    sum(
        ((move["end"][0] - move["start"][0]) ** 2
         + (move["end"][1] - move["start"][1]) ** 2) ** 0.5 * 60 / (insert["feed"] * insert["spindleSpeed"])
        for move in result["moves"] if not move["rapid"]
    ),
)
radius_postprocessor = {
    "controller": "linuxcnc",
    "xMode": "radius",
    "preambleGcode": "G17 G54 G40 G49 G80 G90\n(Custom startup)\n" + presets["startGcode"],
    "endGcode": "G17 G54 G90 G80 G40\nM2 (Program end)",
}
radius_job = {
    **job,
    "operations": [{"name": "Roughing", "operation": roughing, "tool": insert}],
    "postprocessor": radius_postprocessor,
}
radius_result = json.loads(turning_preview(json.dumps(radius_job)))
radius_lines = radius_result["gcode"].splitlines()
assert radius_lines[:13] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "G17 G54 G40 G49 G80 G90", "(Custom startup)",
    "G21 (Units: millimeters)", "G18 (Select XZ plane)",
    "G90 (Absolute positioning)", "G95 (Feed per revolution)",
    "G54 (Work coordinate system 1)", "G8 (Radius mode)",
    "(Roughing)", "(Tool T1: Turning insert)", "T1 M6 (Change to tool 1)",
]
assert radius_lines[-4:] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "G17 G54 G90 G80 G40", "M2 (Program end)",
]
assert "M30" not in radius_lines and "M2" not in radius_lines and "G40" not in radius_lines
explicit_post = {
    **radius_postprocessor, "units": "mm", "feedMode": "per-revolution",
    "dialect": {key: value for key, value in presets["dialect"].items() if key != "programEnd"},
}
assert postprocessor_settings({**explicit_post, "endGcode": "G80"})["shutdown"] == ["G80"]
try:
    postprocessor_settings({**explicit_post, "endGcode": "M2\nM30"})
except ValueError as error:
    assert "final command line in End G-code" in str(error)
else:
    raise AssertionError("End G-code cannot contain an early program end.")
annotated_post = postprocessor_settings({**explicit_post, "dialect": {
    **explicit_post["dialect"],
    "annotations": {**presets["dialect"]["annotations"], "T{tool} M6": "Load tool {tool}"},
}})
annotated_lines = turning_program(
    [{"toolSpec": insert, "coolantMode": "off", "motionLines": [], "name": "Roughing"}], annotated_post).splitlines()
assert "T1 M6 (Load tool 1)" in annotated_lines
assert radius_result["moves"] == result["moves"]
plain_lines = json.loads(turning_preview(json.dumps({
    **radius_job, "postprocessor": {**radius_postprocessor, "comments": "off"},
})))["gcode"].splitlines()
assert plain_lines == [
    line if line in ("(Custom startup)", "M2 (Program end)") else line.split(" (", 1)[0]
    for line in radius_lines if line not in ("(Roughing)", "(Tool T1: Turning insert)")
]
diameter_moves = [line for line in result["gcode"].splitlines() if line.startswith(("G0 ", "G1 "))]
radius_moves = [line for line in radius_lines if line.startswith(("G0 ", "G1 "))]
assert len(diameter_moves) == len(radius_moves)
for diameter_line, radius_line in zip(diameter_moves, radius_moves, strict=True):
    diameter_x = next(word for word in diameter_line.split() if word.startswith("X"))
    radius_x = next(word for word in radius_line.split() if word.startswith("X"))
    assert isclose(float(diameter_x[1:]), float(radius_x[1:]) * 2)

generic_lines = json.loads(turning_preview(json.dumps({
    **radius_job, "postprocessor": {**radius_postprocessor, "controller": "generic"},
})))["gcode"].splitlines()
assert generic_lines == [line for line in radius_lines if line != "G8 (Radius mode)"]

pathpilot_job = {
    **radius_job,
    "operations": radius_job["operations"] * 2,
    "postprocessor": {
        **linuxcnc, "controller": "pathpilot", "lineNumbers": True, "lineNumberStart": 20,
        "lineNumberIncrement": 5, "axisPrecision": 3, "feedPrecision": 2, "spindlePrecision": 1,
        "blankLines": True, "preambleGcode": "(Shop setup)\nG40",
        "postambleGcode": "M2 (Program end)",
    },
}
pathpilot_lines = json.loads(turning_preview(json.dumps(pathpilot_job)))["gcode"].splitlines()
numbered = [line.split(" ", 1) for line in pathpilot_lines if line.startswith("N")]
assert [int(number[1:]) for number, _ in numbered] == list(range(20, 20 + 5 * len(numbered), 5))
commands = [line for _, line in numbered]
assert commands[2] == "G40" and commands[-1] == "M2 (Program end)"
assert [line for line in pathpilot_lines if not line.startswith("N")] == [
    "(Shop setup)", "(Roughing)", "(Tool T1: Turning insert)", "", "(Roughing)",
]
assert "T01 (Change to tool 1)" in commands and all("M6" not in line for line in commands)
assert "G97 S1200.0 M3 (Start spindle clockwise at a fixed 1200.0 RPM)" in commands
assert any(re.fullmatch(r"G1 X-?\d+\.\d{3} Z-?\d+\.\d{3} F\d+\.\d{2}", line) for line in commands)
assert not any(line.startswith(("G7 ", "G8 ")) for line in commands)

custom_job = {
    **radius_job,
    "operations": [{**radius_job["operations"][0], "tool": {**insert, "feed": 0.125, "spindleSpeed": 800}}],
    "postprocessor": {
        **linuxcnc, "controller": "Unlisted shop controller", "units": "inch", "feedMode": "per-minute",
        "axisPrecision": 4, "feedPrecision": 4, "lineNumbers": True,
        "dialect": {
            **presets["dialect"], "header": "%\nO1234", "footer": "%", "feedPerMinuteCode": "G98",
            "toolChange": "T{tool2}{offset2}", "comment": "; {text}",
            "lineNumber": "N{number} {block}", "rapid": "G00 Z{z} X{x}",
            "linear": "G01 Z{z} X{x} F{feed}", "programEnd": "M2",
        },
    },
}
custom_result = json.loads(engine_preview(json.dumps(custom_job)))
custom_lines = custom_result["gcode"].splitlines()
assert custom_lines[:2] == ["%", "O1234"] and "N120 G20 ; Units: inches" in custom_lines
assert any(" G98" in line for line in custom_lines)
assert any(" T0101 ; Change to tool 1" in line for line in custom_lines)
first_rapid = next(line for line in custom_lines if " G00 " in line)
original_rapid = diameter_moves[0]
for axis in ("X", "Z"):
    assert isclose(float(re.search(rf"{axis}(-?[\d.]+)", first_rapid)[1]),
                   float(re.search(rf"{axis}(-?[\d.]+)", original_rapid)[1]) / 25.4, abs_tol=0.00005)
assert any(" G01 " in line and line.endswith(" F3.9370") for line in custom_lines)
assert custom_lines[-2].endswith(" M2") and custom_lines[-1] == "%"
assert [(move["start"], move["end"]) for move in custom_result["moves"]] == [
    (move["start"], move["end"]) for move in result["moves"]
]

grblhal_job = {
    **radius_job,
    "postprocessor": {**linuxcnc, "controller": "grblhal"},
    "operations": [{"name": "Roughing", "operation": {**roughing, "coolantMode": "flood"}, "tool": insert}],
}
grblhal_lines = json.loads(turning_preview(json.dumps(grblhal_job)))["gcode"].splitlines()
assert grblhal_lines[:8] == [
    "M5 (Stop spindle)", "M9 (Coolant off)",
    "G21 (Units: millimeters)", "G18 (Select XZ plane)", "G90 (Absolute positioning)",
    "G95 (Feed per revolution)", "G54 (Work coordinate system 1)", "G7 (Diameter mode)",
]
assert grblhal_lines[8:12] == [
    "(Roughing)", "(Tool T1: Turning insert)", "T1 M6 (Change to tool 1)",
    "G97 S1200 M3 (Start spindle clockwise at a fixed 1200 RPM)",
]
assert "M8" in grblhal_lines
assert grblhal_lines[-3:] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "M30 (End program and rewind)",
]
try:
    turning_preview(json.dumps({
        **radius_job, "postprocessor": {**radius_postprocessor, "preambleGcode": "M02"},
    }))
except ValueError as error:
    assert "Start G-code cannot end the program" in str(error)
else:
    raise AssertionError("A preamble must not terminate the program before machining.")
sequence_job = {
    **job,
    "postprocessor": {
        **linuxcnc,
        "preambleGcode": "(Begin sequence)\n" + presets["startGcode"], "postambleGcode": "(End sequence)",
    },
    "operations": [
        {"name": "Roughing", "operation": roughing, "tool": insert},
        {
            "name": "Profiling",
            "operation": {
                **roughing, "kind": "profiling", "finishPasses": 1, "stockToLeave": 0,
            },
            "tool": insert,
        },
    ],
}
sequence = json.loads(turning_preview(json.dumps(sequence_job)))
assert sequence["gcode"].count("T1 M6") == 1
assert sequence["gcode"].count("M30") == 1
assert sequence["gcode"].splitlines()[:4] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "(Begin sequence)", "G21 (Units: millimeters)",
]
assert sequence["gcode"].splitlines()[-4:] == [
    "M5 (Stop spindle)", "M9 (Coolant off)", "(End sequence)", "M30 (End program and rewind)",
]
sequence_lines = sequence["gcode"].splitlines()
assert sequence_lines.index("(Roughing)") < sequence_lines.index("T1 M6 (Change to tool 1)") < sequence_lines.index("(Profiling)")
assert sequence_lines.count("(Tool T1: Turning insert)") == 1
assert sequence_lines[sequence_lines.index("(Profiling)") + 1].startswith("G0 ")
assert len(sequence["operationTimes"]) == 2
assert sequence["estimatedCuttingSeconds"] == sum(sequence["operationTimes"])
for index, seconds in enumerate(sequence["operationTimes"]):
    moves = [move for move in sequence["moves"] if move["operationIndex"] == index]
    assert all((move["cuttingSeconds"] == 0) == move["rapid"] for move in moves)
    assert isclose(sum(move["cuttingSeconds"] for move in moves), seconds)

stock_job = {**sequence_job, "previewOnly": True, "stockOnly": True}
stock_cache = {}
json.loads(turning_preview(json.dumps(stock_job), stock_cache=stock_cache))
first, second = sequence_job["operations"]
changed_second = {**second, "operation": {**second["operation"], "stockToLeave": 0.1}}
updated_stock_job = {**stock_job, "operations": [first, changed_second]}
progress = []
resumed = json.loads(turning_preview(json.dumps(updated_stock_job), progress.append, stock_cache))
fresh = json.loads(turning_preview(json.dumps(updated_stock_job)))
updates = list(map(json.loads, progress))
assert [p["operationIndex"] for p in updates if p["phase"] == "planning"] == [0, 1]
assert [(p["operationIndex"], p["phase"]) for p in updates if p["phase"] in ("before", "after")] == [
    (1, "before"), (1, "after"),
]
assert resumed["stockFrames"] == fresh["stockFrames"]

reordered = [changed_second, first]
post_job = {**sequence_job, "postOnly": True, "operations": reordered}
cached_post_job = {**post_job, "operations": [
    {**changed_second, "plan": resumed["operationPlans"][1]},
    {**first, "plan": sequence["operationPlans"][0], "motionLines": sequence["motionLines"][0]},
]}
assert json.loads(turning_preview(json.dumps(cached_post_job)))["gcode"] == \
    json.loads(turning_preview(json.dumps(post_job)))["gcode"]
compensated = {}
for mode in ("tipTangent", "tip", "tipCentre", "insertCentre"):
    compensated[mode] = preview("roughing", {**profile, "originZ": 2}, {**insert, "compensation": mode})
tangent = compensated["tipTangent"]
centre = compensated["tipCentre"]
assert len(tangent["tools"][0]) > len(outline({**insert, "noseRadius": 0}))
assert all(data["frames"] == tangent["frames"] for data in compensated.values())
for before, after in zip(tangent["moves"], centre["moves"], strict=True):
    assert isclose(after["end"][0] - before["end"][0], 0.4, abs_tol=1e-6)
    assert isclose(after["end"][1] - before["end"][1], -0.4, abs_tol=1e-6)
first = centre["moves"][0]["start"]
first_rapid = next(line for line in centre["gcode"].splitlines() if line.startswith("G0 "))
coordinates = {word[0]: float(word[1:]) for word in first_rapid.split()[1:]}
assert isclose(coordinates["X"], first[0] * 2, abs_tol=1e-6)
assert isclose(coordinates["Z"], first[1] - 2, abs_tol=1e-6)
assert len({data["gcode"] for data in compensated.values()}) == 4

drill_job = {
    **job,
    "operations": [
        {
            "name": "Roughing",
            "operation": {**roughing, "coolantMode": "mist"},
            "tool": insert,
        },
        {
            "name": "Drilling",
            "operation": {
                **drill_settings, "kind": "drilling", "containmentArea": {"back": -10, "front": 0},
                "peckDepth": 0, "clearance": 3, "coolantMode": "flood",
            },
            "tool": drill,
        },
    ],
}
drill_sequence = json.loads(turning_preview(json.dumps(drill_job)))
assert drill_sequence["gcode"].count("T1 M6") == 1
assert drill_sequence["gcode"].count("T2 M6") == 1
assert drill_sequence["gcode"].count("M30") == 1
assert drill_sequence["gcode"].count("M7") == 1
assert drill_sequence["gcode"].count("M8") == 1
assert all(seconds > 0 for seconds in drill_sequence["operationTimes"])
drill_lines = drill_sequence["gcode"].splitlines()
second_tool = drill_lines.index("T2 M6 (Change to tool 2)")
assert drill_lines[second_tool - 4:second_tool + 3] == [
    "(Drilling)", "M5 (Stop spindle)", "M9 (Coolant off)", "(Tool T2: Twist drill)",
    "T2 M6 (Change to tool 2)", "G97 S800 M3 (Start spindle clockwise at a fixed 800 RPM)", "M8",
]
css_tool = {key: value for key, value in insert.items() if key != "spindleSpeed"}
css_tool.update(surfaceSpeed=150, maxSpindleSpeed=1800)
css_job = {
    **drill_job,
    "operations": [{**drill_job["operations"][0], "tool": css_tool}, drill_job["operations"][1]],
}
css_sequence = json.loads(turning_preview(json.dumps(css_job)))
assert "T1 M6 (Change to tool 1)\nG96 D1800 S150 M3" in css_sequence["gcode"]
assert "T2 M6 (Change to tool 2)\nG97 S800 M3" in css_sequence["gcode"]
assert css_sequence["operationTimes"] == drill_sequence["operationTimes"]
for controller, maximum, expected in [
    ("masso", 1800, "requires fixed RPM"),
    ("mach4", 1800, "requires fixed RPM"),
    ("linuxcnc", None, "Set Maximum spindle speed"),
    ("grblhal", 1800, "requires fixed RPM"),
]:
    invalid_css_job = {
        **css_job,
        "postprocessor": {**linuxcnc, "controller": controller},
        "operations": [{**css_job["operations"][0], "tool": {**css_tool, "maxSpindleSpeed": maximum}}],
    }
    try:
        turning_preview(json.dumps(invalid_css_job))
    except ValueError as error:
        assert expected in str(error)
    else:
        raise AssertionError("Invalid constant surface speed posting must be rejected.")
same_mode_job = {
    **drill_job,
    "operations": [
        {**item, "operation": {**item["operation"], "coolantMode": "mist"}}
        for item in drill_job["operations"]
    ],
}
same_mode_sequence = json.loads(turning_preview(json.dumps(same_mode_job)))
assert same_mode_sequence["gcode"].count("M7") == 2
assert same_mode_sequence["gcode"].count("M8") == 0
for invalid_job, expected in (
    ({**radius_job, "postprocessor": "linuxcnc"}, "requires a command configuration"),
    ({**job, "operation": roughing, "tool": insert}, "must include an operations list"),
):
    try:
        turning_preview(json.dumps(invalid_job))
    except ValueError as error:
        assert expected in str(error)
    else:
        raise AssertionError("Old preview request formats must be rejected.")
try:
    preview("roughing", coolantMode="unsupported")
except ValueError as error:
    assert "Coolant mode must be Off, Mist, or Flood" in str(error)
else:
    raise AssertionError("Unknown coolant modes must be rejected.")
assert {move["operationIndex"] for move in sequence["moves"]} == {0, 1}
assert sequence["frames"][0]["polygons"] != sequence["frames"][-1]["polygons"]
assert sequence["frames"][0]["remainingArea"] > sequence["frames"][-1]["remainingArea"]
completed_frames = [frame for frame in sequence["frames"] if frame["operationComplete"]]
assert [frame["operationIndex"] for frame in completed_frames] == [0, 1]
assert completed_frames[0]["remainingArea"] > completed_frames[1]["remainingArea"]
round_tool = preview("roughing", tool={**insert, "shape": "R", "edgeLength": 6})
assert len(round_tool["tools"][0]) > 4
configured_rough = preview("roughing", passOffset=2.5, stockToLeave=0.5, clearance=5, feed=75)
assert configured_rough["moves"] != result["moves"]
assert any("F75" in line for line in configured_rough["gcode"].splitlines())
offset = preview("roughing", {**profile, "originZ": -5.5})
assert offset["moves"] == result["moves"]
for original, shifted in zip(result["gcode"].splitlines(), offset["gcode"].splitlines(), strict=True):
    for before, after in zip(original.split(), shifted.split(), strict=True):
        if before.startswith("Z"):
            assert after.startswith("Z") and isclose(float(after[1:]), float(before[1:]) + 5.5)
        else:
            assert before == after

finish = preview("profiling")
assert any(not move["rapid"] and 15.9 <= move["end"][0] <= 16.1 and move["end"][1] <= -30
           for move in finish["moves"])
configured_finish = preview("profiling", finishPasses=2, stockToLeave=0.4, feed=88)
assert configured_finish["moves"] != finish["moves"]
assert any("F88" in line for line in configured_finish["gcode"].splitlines())

recessed = {**profile, "points": [
    [0, 0], [16, 0], [16, -12], [11, -12], [11, -22], [16, -22], [16, -40], [0, -40],
]}
groove = preview("roughing", recessed, grooving_tool,
                 direction="Radial", allowGrooving=True, stockToLeave=0,
                 containmentArea={"back": -20, "front": -12, "inner": 11, "outer": 16},
                 feed=77, passOffset=0.8, clearance=4)
plunges = [move for move in groove["moves"] if not move["rapid"] and move["end"][0] < move["start"][0]]
assert plunges and min(move["end"][0] for move in plunges) < 11.1
assert all(move["start"][1] == move["end"][1] and -20 <= move["end"][1] <= -12 for move in plunges)
assert any("F77" in line for line in groove["gcode"].splitlines())

cylinder = {
    "points": [[0, 0], [10, 0], [10, -20], [0, -20]],
    "stockRadius": 20,
    "stockLength": 50,
    "originZ": 0,
}
chamfer = preview(
    "chamfer", cylinder, chamferSize=1, chamferSide="Front", cornerIndex=1, passOffset=0.25,
)
assert any(not move["rapid"] for move in chamfer["moves"])
for side, index in (("Front", 1), ("Back", 2)):
    grooving_chamfer = preview(
        "chamfer", cylinder, grooving_tool,
        chamferSize=1, chamferSide=side, cornerIndex=index, passOffset=0.25,
    )
    assert any(not move["rapid"] and move["start"][0] != move["end"][0]
               and move["start"][1] != move["end"][1] for move in grooving_chamfer["moves"])

thread_tool = {"kind": "thread", "number": 4, "profileAngle": 60, "width": 8, "tipRadius": 0.05,
               "feed": 100, "spindleSpeed": 500, "name": "Threading"}
thread_outline = outline(thread_tool)
assert isclose(min(x for x, _ in thread_outline), 0, abs_tol=1e-6)
thread_settings = {
    "pitch": 1, "passOffset": 0.1, "springPasses": 1,
    "containmentArea": {"back": -20, "front": 4, "inner": 9.4, "outer": 10},
}
thread_stock = {**cylinder, "stockRadius": 10}
thread = preview("threading", thread_stock, thread_tool, **thread_settings)
assert any(line.startswith("G33 ") and " K1" in line for line in thread["gcode"].splitlines())
assert thread["estimatedCuttingSeconds"] > 0
partial_frames = [
    frame for frame in thread["frames"]
    if frame["moveIndex"] < frame["position"] < frame["moveIndex"] + 1
]
assert any(
    first["moveIndex"] == second["moveIndex"] and first["remainingArea"] > second["remainingArea"]
    for first, second in zip(partial_frames, partial_frames[1:])
), "Stock should shrink more than once within a single threading pass"
assert thread["frames"][-1]["position"] == len(thread["moves"])


def remaining_radius(polygons, z):
    return max(
        x0 + (x1 - x0) * (z - z0) / (z1 - z0)
        for polygon in polygons
        for (x0, z0), (x1, z1) in zip(polygon, polygon[1:] + polygon[:1])
        if min(z0, z1) <= z < max(z0, z1)
    )


thread_polygons = thread["frames"][-1]["polygons"]
for root_z in (-5, -6, -7):
    assert isclose(remaining_radius(thread_polygons, root_z), 9.4, abs_tol=0.01)
    assert 9.6 < remaining_radius(thread_polygons, root_z - 0.25) < 9.95
    assert isclose(remaining_radius(thread_polygons, root_z - 0.5), 10, abs_tol=0.01)

for controller, units, units_code, feed_mode, tool_call, lead in (
    ("masso", "mm", "G21", "G95", "T4 M06", 1),
    ("mach4", "inch", "G20", "G99", "T0404", 1 / 25.4),
):
    posted = preview(
        "threading", thread_stock, thread_tool, **thread_settings,
        postprocessor={**linuxcnc, "controller": controller, "units": units, "feedPrecision": 2, "comments": "off"},
    )
    commands = posted["gcode"].splitlines()
    assert commands[:7] == ["M5", "M9", units_code, "G18", "G90", feed_mode, "G54"]
    assert commands[7:9] == [tool_call, "G97 S500 M3"]
    thread_blocks = [block for block in commands if block.startswith("G32 ")]
    assert len(thread_blocks) == sum(line.startswith("G33 ") for line in thread["gcode"].splitlines())
    assert thread_blocks and all(
        isclose(float(re.fullmatch(r"G32 Z-?\d+(?:\.\d+)? F([\d.]+)", block)[1]), lead)
        for block in thread_blocks
    )
    assert posted["moves"] == thread["moves"]

for position, expected_z in (("left", -20), ("neutral", -21), ("right", -22)):
    tool = {**grooving_tool, "nosePosition": position}
    parting = preview(
        "parting", cylinder, tool, peckDepth=0.5, retractMode="partial", chipBreakRetractWidths=1,
        containmentArea={"back": -22, "front": -20, "inner": 0, "outer": 20},
    )
    nose_zs = [z for _, z in outline(tool)]
    assert (expected_z + min(nose_zs), expected_z + max(nose_zs)) == (-22, -20)
    feed_zs = [
        float(word[1:])
        for line in parting["gcode"].splitlines() if line.startswith("G1 ")
        for word in line.split() if word.startswith("Z")
    ]
    assert feed_zs and all(z == expected_z for z in feed_zs)

inset = {**profile, "points": [[x, z - 2] for x, z in profile["points"]]}
drilling_area = {"back": -12, "front": 2}
drilling = preview("drilling", inset, drill, containmentArea=drilling_area, peckDepth=3, clearance=6, feed=45)
assert all(move["start"][0] == move["end"][0] == 0 for move in drilling["moves"])
drilling_cuts = [move for move in drilling["moves"] if not move["rapid"]]
assert drilling_cuts[0]["start"][1] == 2
assert drilling_cuts[-1]["end"][1] == -12
assert any(move["rapid"] and move["end"][1] > move["start"][1] for move in drilling["moves"])
partial_retract_drilling = preview(
    "drilling", inset, drill, containmentArea=drilling_area, peckDepth=3, clearance=6, feed=45,
    retractMode="partial", chipBreakRetractDiameters=0.5,
)
assert partial_retract_drilling["moves"] != drilling["moves"]
wide_gap_drilling = preview(
    "drilling", inset, drill, containmentArea=drilling_area, peckDepth=3, clearance=6, feed=45, tipCompensation=True,
    retractMode="full", reentryGapDiameters=2,
)
assert wide_gap_drilling["moves"] != drilling["moves"]
assert min(move["end"][1] for move in wide_gap_drilling["moves"]) < -12
area = preview("roughing", containmentArea={"back": -84, "front": 5, "inner": 15, "outer": 25})
area_cuts = [move for move in area["moves"] if not move["rapid"]]
assert area_cuts and area["moves"] != result["moves"]
assert all(15 <= x <= 25 and -84 <= z <= 5 for move in area_cuts for x, z in (move["start"], move["end"]))
print("Verified all LibLathe operation previews.")
