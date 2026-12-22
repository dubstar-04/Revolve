"""Stock removal simulation and cached stock snapshots."""

import json
import math

from liblathe.base.segmentgroup import StockPreview

from .units import dimension


def initial_stock(profile):
    stock_radius = dimension(profile["stockRadius"], "Stock radius", 0.1)
    stock_length = dimension(profile["stockLength"], "Stock length", 0.1)
    return StockPreview([
        (0, -stock_length), (stock_radius, -stock_length),
        (stock_radius, 0), (0, 0),
    ])


def stock_geometry(stock):
    return {
        "polygons": stock.polygons(),
        "remainingArea": stock.area,
        "uncertainRetentions": stock.uncertain_retentions,
    }


def report_stock(on_progress, phase, index, geometry):
    if on_progress is not None:
        on_progress(json.dumps({
            "phase": phase, "operationIndex": index, **geometry,
        }, allow_nan=False))


def cut_stock(stock, outline, move):
    if move["rapid"]:
        return
    start, end = move["start"], move["end"]
    if "pitch" not in move:
        stock.remove_feeds(outline, [(*start, *end)])
        return

    x, start_z = start
    length = abs(end[1] - start_z)
    step = math.copysign(move["pitch"], end[1] - start_z)
    last_turn = math.floor((length + 1e-9) / abs(step))
    # Each spindle revolution brings the insert through the same XZ section.
    positions = (start_z + turn * step for turn in range(last_turn + 1))
    stamps = [(x, z, x, z) for z in positions]
    stock.remove_feeds(outline, stamps)


def stock_key(item, result):
    return result["operationIndex"], item["operation"], item["tool"]


def remaining_stock(profile, items, results, on_progress, cache):
    if cache is None:
        cache = {}
    snapshots = cache.get("snapshots", []) if cache.get("profile") == profile else []
    keys = [stock_key(item, result) for item, result in zip(items, results)]
    prefix = 0
    for key, (saved_key, _, _) in zip(keys, snapshots):
        if key != saved_key:
            break
        prefix += 1
    updated = snapshots[:prefix]
    stock = updated[-1][1].copy() if prefix else initial_stock(profile)
    geometry = updated[-1][2] if prefix else stock_geometry(stock)
    for key, result in zip(keys[prefix:], results[prefix:]):
        index = result["operationIndex"]
        report_stock(on_progress, "before", index, geometry)
        for move in result["moves"]:
            cut_stock(stock, result["tool"], move)
        geometry = stock_geometry(stock)
        report_stock(on_progress, "after", index, geometry)
        updated.append((key, stock.copy(), geometry))
    cache.update(profile=profile, snapshots=updated)
    return [{"operationIndex": key[0], **frame} for key, _, frame in updated]
