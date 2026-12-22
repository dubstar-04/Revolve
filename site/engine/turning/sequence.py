"""Turning job entry point that sequences planning, posting and stock simulation."""

import json

from .planning import operation_result
from .post import coolant_mode, operation_motion_lines, postprocessor_settings, turning_program
from .stock import cut_stock, initial_stock, remaining_stock, report_stock, stock_geometry, stock_key
from .tools import insert_preview_radius, make_tool, move_at_reference, outline_at_reference, tool_outline


def turning_sequence(job, on_progress=None, stock_cache=None):
    profile = job["profile"]
    settings = None if job.get("previewOnly") else postprocessor_settings(job.get("postprocessor"))
    items = job["operations"]
    results = []
    plans = []
    motion_lines = []
    for index, item in enumerate(items):
        operation_index = item.get("index", index)
        if on_progress is not None:
            on_progress(json.dumps({"phase": "planning", "operationIndex": operation_index}))
        coolant = coolant_mode(item["operation"].get("coolantMode"))
        plan_result = item.get("plan")
        if plan_result is None:
            plan_result = operation_result(profile, item["operation"], item["tool"])
        plans.append(plan_result)
        lines = None
        if settings is not None:
            lines = item.get("motionLines")
            if lines is None:
                lines = operation_motion_lines(plan_result, profile, item["tool"], settings)
        motion_lines.append(lines)
        result = {**plan_result, "toolSpec": item["tool"], "coolantMode": coolant, "motionLines": lines}
        results.append({**result, "operationIndex": item.get("index", index), "name": item.get("name")})

    if on_progress is not None:
        on_progress(json.dumps({"phase": "working", "operationIndex": None}))
    program = None if settings is None else turning_program(results, settings)
    response = {
        "gcode": program,
        "operationPlans": plans,
        "motionLines": motion_lines,
        "operationTimes": [result["estimatedCuttingSeconds"] for result in results],
        "estimatedCuttingSeconds": sum(result["estimatedCuttingSeconds"] for result in results),
    }
    if job.get("postOnly"):
        return json.dumps(response, allow_nan=False)
    if job.get("stockOnly"):
        response["stockFrames"] = remaining_stock(profile, items, results, on_progress, stock_cache)
        return json.dumps(response, allow_nan=False)

    stock = initial_stock(profile)
    snapshots = []
    timeline = []
    tools = [outline_at_reference(result["tool"], result["reference"]) for result in results]

    sample_interval = max(0.25, response["estimatedCuttingSeconds"] / 80)
    sample_index = 1
    elapsed = 0.0
    frames = [{
        "position": 0,
        "moveIndex": -1,
        "operationIndex": -1,
        "operationComplete": False,
        **stock_geometry(stock),
    }]
    move_index = 0
    for tool_index, result in enumerate(results):
        operation_index = result["operationIndex"]
        if on_progress is not None:
            report_stock(on_progress, "before", operation_index, stock_geometry(stock))
        for operation_move_index, move in enumerate(result["moves"]):
            timeline_move = {
                **move_at_reference(move, result["reference"]),
                "operationIndex": operation_index,
                "toolIndex": tool_index,
            }
            timeline.append(timeline_move)
            seconds = move["cuttingSeconds"]
            end_time = elapsed + seconds
            sample_time = sample_index * sample_interval
            while sample_time < end_time - 1e-9:
                fraction = (sample_time - elapsed) / seconds
                partial = stock.copy()
                end = [start + (finish - start) * fraction for start, finish in zip(move["start"], move["end"])]
                cut_stock(partial, result["tool"], {**move, "end": end})
                frames.append({
                    "position": move_index + fraction,
                    "moveIndex": move_index,
                    "operationIndex": operation_index,
                    "operationComplete": False,
                    **stock_geometry(partial),
                })
                sample_index += 1
                sample_time = sample_index * sample_interval
            sample_at_end = seconds > 0 and sample_time <= end_time + 1e-9
            if sample_at_end:
                sample_index += 1
            elapsed = end_time

            # Keep completed stock identical to the stock-only path.
            cut_stock(stock, result["tool"], move)
            operation_complete = operation_move_index == len(result["moves"]) - 1
            if sample_at_end or operation_complete:
                frame = {
                    "position": move_index + 1,
                    "moveIndex": move_index,
                    "operationIndex": operation_index,
                    "operationComplete": operation_complete,
                    **stock_geometry(stock),
                }
                frames.append(frame)
            move_index += 1
        if on_progress is not None or stock_cache is not None:
            geometry = stock_geometry(stock)
            report_stock(on_progress, "after", operation_index, geometry)
            if stock_cache is not None:
                snapshots.append((stock_key(items[tool_index], result), stock.copy(), geometry))
    if stock_cache is not None:
        stock_cache.update(profile=profile, snapshots=snapshots)
    return json.dumps({
        **response,
        "moves": timeline,
        "tools": tools,
        "frames": frames,
    }, allow_nan=False)


def turning_preview(payload, on_progress=None, stock_cache=None):
    job = json.loads(payload)
    if "toolGeometry" in job:
        spec = job["toolGeometry"]
        tool, reference = make_tool(spec)
        return json.dumps({
            "outline": outline_at_reference(tool_outline(tool), reference),
            "edgeLength": tool.edge_length,
            **({"previewRadius": insert_preview_radius(spec)} if spec["kind"] == "insert" else {}),
        }, allow_nan=False)
    if not isinstance(job.get("operations"), list):
        raise ValueError("The preview request must include an operations list.")
    return turning_sequence(job, on_progress, stock_cache)
