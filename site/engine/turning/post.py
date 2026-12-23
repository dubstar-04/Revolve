"""G-code post processing for planned turning operations."""

from decimal import Decimal
import math
import re

from .units import dimension


def format_number(value):
    return f"{value:.6f}".rstrip("0").rstrip(".") or "0"


def command_words(line, comment):
    before, _, after = comment.partition("{text}")
    if before and before in line:
        pattern = re.escape(before) + (".*?" + re.escape(after) if after else ".*")
        line = re.sub(pattern, "", line)
    return re.sub(r"\([^()]*\)|;.*|<[^<>]*>|\s+", "", line).upper()


def command_block(value, label, comment):
    if not isinstance(value, str):
        raise ValueError(f"{label} must be text.")
    lines = value.strip().splitlines()
    words = [command_words(line, comment) for line in lines]
    commands = [word for word in words if word]
    if any(word.startswith("%") for word in commands):
        raise ValueError(f"{label} cannot contain a % program delimiter.")
    return lines, commands


def render(template, **words):
    return re.sub(r"\{([A-Za-z0-9]+)\}", lambda token: str(words[token[1]]), template)


def blocks(template):
    return template.splitlines()


def postprocessor_settings(value):
    if not isinstance(value, dict) or not isinstance(value.get("dialect"), dict):
        raise ValueError("Postprocessor requires a command configuration.")
    dialect = value["dialect"]
    x_mode = value.get("xMode")
    if x_mode not in ("diameter", "radius"):
        raise ValueError("X output mode must be diameter or radius.")
    units, feed_mode = value.get("units"), value.get("feedMode")
    if units not in ("mm", "inch") or feed_mode not in ("per-revolution", "per-minute"):
        raise ValueError("Choose valid output units and feed mode.")
    units_code = dialect["metricCode" if units == "mm" else "inchCode"]
    feed_mode_code = dialect["feedPerRevCode" if feed_mode == "per-revolution" else "feedPerMinuteCode"]
    x_mode_code = dialect[x_mode + "Code"]

    formatting = {}
    formatting["comments"] = value.get("comments", "all")
    if formatting["comments"] not in ("off", "operations", "all"):
        raise ValueError("Comments must be Off, Operations or All.")
    for key, default in (("blankLines", False), ("lineNumbers", False)):
        setting = value.get(key, default)
        if type(setting) is not bool:
            raise ValueError(f"{key} must be on or off.")
        formatting[key] = setting
    for key, default, minimum, maximum in (
        ("lineNumberStart", 100, 0, 2**53 - 1), ("lineNumberIncrement", 10, 1, 2**53 - 1),
        ("axisPrecision", None, 0, 8), ("feedPrecision", None, 2, 8),
        ("spindlePrecision", None, 0, 8),
    ):
        setting = value.get(key, default)
        if not (default is None and setting is None) and (
            type(setting) is not int or not minimum <= setting <= maximum
        ):
            raise ValueError(f"{key} must be a whole number from {minimum} to {maximum}.")
        formatting[key] = setting

    comment = dialect["comment"]
    preamble = value.get("preambleGcode")
    if isinstance(preamble, str):
        preamble = render(preamble, units=units_code, feedMode=feed_mode_code, xMode=x_mode_code)
    preamble, preamble_commands = command_block(preamble, "Start G-code", comment)
    legacy_end = "endGcode" not in value
    end_key = "postambleGcode" if legacy_end else "endGcode"
    shutdown, end_commands = command_block(value.get(end_key), "End G-code", comment)
    aliases = dialect["endAliases"] if legacy_end else ["M2", "M30", *dialect["endAliases"]]
    custom_end = False
    if aliases:
        program_end = "|".join(rf"{code[0]}\+?0*{int(code[1:])}(?:\.0+)?"
                               for code in aliases)
        end_word = re.compile(rf"(?:{program_end})(?![\d.])")
        if any(end_word.search(line) for line in preamble_commands):
            raise ValueError("Start G-code cannot end the program. Put the end command in End G-code.")
        custom_end = bool(end_commands and re.fullmatch(rf"(?:N\d+)?(?:{program_end})", end_commands[-1]))
        if any(end_word.search(line) for line in (end_commands[:-1] if custom_end else end_commands)):
            raise ValueError("The end command must be on its own final command line in End G-code.")

    stops = [*blocks(dialect["spindleStop"]), *blocks(dialect["coolantOff"])]
    startup = [*stops, *(line for line in preamble if line.strip())]
    if legacy_end and not custom_end:
        shutdown.extend(blocks(dialect["programEnd"]))
    return {
        **formatting, "dialect": dialect, "startup": startup, "stops": stops, "shutdown": shutdown,
        "unitScale": 1 if units == "mm" else 25.4, "diameter": x_mode == "diameter",
        "feedPerMinute": feed_mode == "per-minute",
    }


def coolant_mode(value):
    if value not in ("off", "mist", "flood"):
        raise ValueError("Coolant mode must be Off, Mist, or Flood.")
    return value


def spindle_word(speed, precision):
    text = format_number(speed) if precision is None else f"{speed:.{precision}f}"
    if float(text) <= 0:
        raise ValueError("Increase spindle precision: the configured speed rounds to zero.")
    return text


def spindle_command(tool, settings):
    dialect, precision = settings["dialect"], settings["spindlePrecision"]
    if "surfaceSpeed" not in tool:
        speed = dimension(tool["spindleSpeed"], "Spindle speed", 1, "RPM")
        rpm = spindle_word(speed, precision)
        return blocks(render(dialect["rpm"], rpm=rpm))
    if not dialect["css"]:
        raise ValueError("This postprocessor requires fixed RPM; no constant surface speed command is configured.")
    if settings["feedPerMinute"]:
        raise ValueError("Feed-per-minute output requires fixed RPM. Use feed per revolution with constant surface speed.")
    maximum = tool.get("maxSpindleSpeed")
    if type(maximum) is not int or maximum < 1:
        raise ValueError("Set Maximum spindle speed in Job Properties before posting constant surface speed.")
    speed = dimension(tool["surfaceSpeed"], "Surface speed", 0.1, "m/min")
    if settings["unitScale"] != 1:
        speed /= 0.3048
    return blocks(render(dialect["css"], maxRpm=maximum, surfaceSpeed=spindle_word(speed, precision)))


def numbered_lines(lines, start, increment, dialect):
    number = start
    template = dialect["lineNumber"]
    prefix = template.partition("{number}")[0]
    manual = re.compile(rf"^{re.escape(prefix.upper())}\d+|^O\d+")
    for line in lines:
        words = command_words(line, dialect["comment"]).lstrip("/")
        if not words:
            yield line
            continue
        if manual.match(words):
            raise ValueError("Automatic line numbering cannot be combined with manual line or program numbers.")
        if number > dialect["lineNumberLimit"]:
            raise ValueError("Line numbering exceeds the configured limit. Reduce the start or increment.")
        block = line.lstrip()
        if block.startswith("/"):
            yield "/" + render(template, number=number, block=block[1:].lstrip())
        else:
            yield render(template, number=number, block=block)
        number += increment


def turning_program(results, settings):
    dialect = settings["dialect"]
    labels, annotate = settings["comments"] != "off", settings["comments"] == "all"
    comment = dialect["comment"]
    annotation = annotator(dialect["annotations"])
    annotated = set()
    lines = list(settings["startup"])
    current_tool = None
    current_spindle = None
    current_coolant_mode = "off"
    for index, result in enumerate(results):
        if index and settings["blankLines"]:
            lines.append("")
        tool = result["toolSpec"]
        number = tool["number"]
        operation_coolant_mode = result["coolantMode"]
        if operation_coolant_mode != "off" and not dialect[operation_coolant_mode]:
            raise ValueError(f"No {operation_coolant_mode} coolant command is configured.")
        spindle = spindle_command(tool, settings)
        if type(number) is not int or number < 1:
            raise ValueError("Tool number must be a positive integer.")
        if labels:
            name = result["name"]
            if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]*", name):
                raise ValueError("Invalid operation name for a G-code comment.")
            lines.append(render(comment, text=name))
        if number != current_tool:
            if current_tool is not None:
                lines.extend(settings["stops"])
                current_coolant_mode = "off"
            change_tool = blocks(render(dialect["toolChange"], tool=number, tool2=f"{number:02d}",
                                        offset=number, offset2=f"{number:02d}"))
            if not change_tool and current_tool is not None:
                raise ValueError("Configure a tool-change command before posting a multi-tool job.")
            if labels:
                tool_name = tool.get("name")
                if not isinstance(tool_name, str) or not tool_name.strip():
                    raise ValueError("Tool name must be non-empty text.")
                comment_name = re.sub(r"[^A-Za-z0-9 -]+", " ", tool_name).strip()
                if not comment_name:
                    raise ValueError("Tool name must contain letters or numbers for a G-code comment.")
                lines.append(render(comment, text=f"Tool T{number}: {comment_name}"))
            if annotate and change_tool:
                text = annotation(change_tool[-1]) or f"Change to tool {number}"
                change_tool[-1] += " " + render(comment, text=text)
                annotated.add(len(lines) + len(change_tool) - 1)
            lines.extend((*change_tool, *spindle))
            current_tool, current_spindle = number, spindle
        elif spindle != current_spindle:
            lines.extend((*blocks(dialect["spindleStop"]), *spindle))
            current_spindle = spindle
        if operation_coolant_mode != current_coolant_mode:
            if current_coolant_mode != "off":
                lines.extend(blocks(dialect["coolantOff"]))
            if operation_coolant_mode != "off":
                lines.extend(blocks(dialect[operation_coolant_mode]))
            current_coolant_mode = operation_coolant_mode
        lines.extend(result["motionLines"])
    lines.extend(settings["stops"])
    lines.extend(settings["shutdown"])
    if annotate:
        lines = [f"{line} {render(comment, text=text)}"
                 if index not in annotated and (text := annotation(line)) else line
                 for index, line in enumerate(lines)]
    if settings["lineNumbers"]:
        lines = numbered_lines(lines, settings["lineNumberStart"], settings["lineNumberIncrement"], dialect)
    return "\n".join((*blocks(dialect["header"]), *lines, *blocks(dialect["footer"])))


def annotator(annotations):
    """Return a function giving the annotation for a line; keys may contain {name} placeholders."""
    templates = []
    for key, text in annotations.items():
        names = re.findall(r"\{([A-Za-z0-9]+)\}", key)
        if names:
            pattern = "(.+?)".join(map(re.escape, re.split(r"\{[A-Za-z0-9]+\}", key)))
            templates.append((re.compile(pattern), names, text))

    def annotation(line):
        if line in annotations:
            return annotations[line]
        for pattern, names, text in templates:
            if match := pattern.fullmatch(line):
                words = {}
                if all(words.setdefault(name, value) == value for name, value in zip(names, match.groups())):
                    return render(text, **words)
        return None
    return annotation


def post_number(value, precision=None):
    if precision is not None:
        return f"{value:.{precision}f}"
    text = str(value)
    return format(Decimal(text), "f") if "e" in text.lower() else text


def motion_block(kind, params, previous, current, x, z, tool, settings):
    dialect = settings["dialect"]
    scale = settings["unitScale"]
    precision = settings["axisPrecision"]
    words = {
        "x": post_number(x * (2 if settings["diameter"] else 1) / scale, precision),
        "z": post_number(z / scale, precision),
    }
    if kind == "G0":
        return render(dialect["rapid"], **words)
    if kind == "G1":
        feed = params.get("F", tool["feed"])
        if scale != 1:
            feed /= scale
        if settings["feedPerMinute"]:
            if "surfaceSpeed" in tool:
                raise ValueError("Feed-per-minute output requires fixed RPM. Use feed per revolution with constant surface speed.")
            feed *= float(spindle_word(tool["spindleSpeed"], settings["spindlePrecision"]))
        words["feed"] = post_number(feed, settings["feedPrecision"])
        if float(words["feed"]) <= 0:
            raise ValueError("Increase feed precision: the configured feed rounds to zero.")
        return render(dialect["linear"], **words)
    template = dialect["thread"]
    if not template:
        raise ValueError("No threading command is configured for this postprocessor.")
    if "{x}" not in template and (
        previous is None or not math.isclose(current[0], previous[0], rel_tol=0, abs_tol=1e-9)
    ):
        raise ValueError("The configured threading command only supports straight Z-axis threading.")
    lead = dimension(params.get("K"), "Thread pitch", 0.1)
    words["lead"] = post_number(lead if scale == 1 else lead / scale)
    return render(template, **words)


def operation_motion_lines(plan_result, profile, tool, settings):
    dx, dz = plan_result["reference"]
    lines = []
    previous = None
    for kind, params in plan_result["motions"]:
        current = [params["X"], params["Z"]]
        lines.append(motion_block(
            kind, params, previous, current, current[0] + dx,
            current[1] + dz - profile["originZ"], tool, settings,
        ))
        previous = current
    return lines
