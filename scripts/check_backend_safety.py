"""The backend can't move hardware, reach the network, run a process, open a file or read config-entry secrets.

Walks the syntax tree of every Python file in the integration, so nothing can hide behind formatting, and holds it to
allowlists rather than a list of banned spellings: the modules it may import and the names it may take from each, the
builtins it may use, and the Home Assistant API it may reach. What reaches a file or another integration's data is
held to the exact code it is in today. Anything else fails, so a new import or a new call into Home Assistant is a
change to the lists below, made where a reviewer sees it.
Usage: python3 scripts/check_backend_safety.py [repo_root]
"""

from __future__ import annotations

import ast
import builtins
import json
import sys
from pathlib import Path

# Each module the integration may import, with the names it may take from it, by `from m import name` or as
# `m.name`. A module object carries the modules it imported (json.codecs opens files, typing.sys reaches every loaded
# module), so even the standard library is held to names. "*" is for math alone, which holds only numbers.
ALLOWED_IMPORTS = {
    "__future__": {"annotations"},
    # Not its streams, subprocesses or event loop.
    "asyncio": {"CancelledError", "Lock", "Semaphore", "Task", "wait"},
    "bisect": {"bisect_right"},
    "collections": {"Counter"},
    "collections.abc": {"Callable", "Iterable", "Sequence"},
    "dataclasses": {"dataclass"},
    "datetime": {"datetime", "time", "timedelta", "tzinfo"},
    "functools": {"partial"},
    "heapq": {"merge"},
    "json": {"dumps"},
    # Not its file or socket handlers.
    "logging": {"getLogger"},
    "math": {"*"},
    # Held below to the panel's own folder.
    "pathlib": {"Path"},
    "re": {"compile"},
    "typing": {"Any", "NamedTuple"},
    # Packages Home Assistant itself depends on: the manifest has no requirements. select is a read, run in the
    # recorder's own session.
    "probatio": {"Coerce", "Inclusive", "Required"},
    "sqlalchemy": {"select"},
    # Home Assistant: registering the panel, its files and its commands; its own storage and config flow; reading
    # registries, states and the recorder. No service, event, state, entity, network or template helper.
    "homeassistant.components.frontend": {"async_remove_panel"},
    "homeassistant.components.http": {"StaticPathConfig"},
    "homeassistant.components.panel_custom": {"async_register_panel"},
    "homeassistant.components.websocket_api": {
        "ActiveConnection", "async_register_command", "async_response", "require_admin", "websocket_command",
    },
    "homeassistant.components.logbook.helpers": {"async_determine_event_types", "async_filter_entities"},
    "homeassistant.components.logbook.processor": {"EventProcessor"},
    "homeassistant.components.recorder": {"get_instance"},
    "homeassistant.components.recorder.db_schema": {"RecorderRuns"},
    "homeassistant.components.recorder.history": {"get_significant_states"},
    "homeassistant.components.recorder.models": {"process_timestamp"},
    "homeassistant.components.recorder.util": {"session_scope"},
    "homeassistant.config_entries": {"ConfigEntry", "ConfigFlow", "ConfigFlowResult"},
    "homeassistant.core": {"HomeAssistant", "callback"},
    "homeassistant.exceptions": {"ConfigEntryError"},
    "homeassistant.helpers.area_registry": {"AreaRegistry", "async_get"},
    "homeassistant.helpers.device_registry": {"DeviceEntryType", "async_get"},
    "homeassistant.helpers.entity_registry": {"RegistryEntry", "async_get"},
    "homeassistant.helpers.storage": {"Store"},
    "homeassistant.loader": {"async_get_integration", "async_get_integrations"},
    "homeassistant.util.dt": {"get_default_time_zone", "utc_from_timestamp", "utcnow"},
}  # fmt: skip
# Builtins for computation. Not open, eval, exec, compile, __import__, globals, vars, setattr or anything else that
# reaches a file or picks code by name at run time. Exception classes are allowed as they are.
ALLOWED_BUILTINS = {
    "abs", "all", "any", "bool", "chr", "dict", "divmod", "enumerate", "filter", "float", "frozenset", "getattr",
    "hasattr", "int", "isinstance", "iter", "len", "list", "map", "max", "min", "next", "object", "ord", "range",
    "repr", "reversed", "round", "set", "sorted", "staticmethod", "str", "sum", "tuple", "zip",
}  # fmt: skip
# Everything the integration takes from hass, as whole chains. hass.states held in a variable fails, as does any
# chain not listed (hass.services, hass.bus, hass.config.path). hass itself may only be passed as an argument.
HASS_API = {
    "hass.async_create_background_task", "hass.auth.async_get_user", "hass.config.components",
    "hass.config_entries.async_loaded_entries", "hass.data", "hass.data.get", "hass.data.setdefault",
    "hass.http.async_register_static_paths", "hass.states.get", "self._hass.states.get",
}  # fmt: skip
HASS_ROOTS = {"hass", "_hass"}
# hass's own attributes, refused off anything but hass, so hass passed into a function under another name gets no
# further than the chains above.
HASS_ATTRS = {"services", "states", "bus", "config", "config_entries", "auth", "http"}
# The event loop opens sockets and runs processes, and any task or future hands it out.
LOOP_ATTRS = {"loop", "get_loop"}
# Home Assistant's event-loop API is named async_. These are the methods the integration calls, on whatever object
# they hang off: the panel, its files and commands registered; its own storage and config flow; registries, users
# and the recorder read. A registry's writes, services, events and states are not here.
HA_ASYNC_API = {
    "async_add_executor_job", "async_create_background_task", "async_create_entry", "async_get", "async_get_area",
    "async_get_user", "async_load", "async_loaded_entries", "async_register_command", "async_register_panel",
    "async_register_static_paths", "async_remove_panel", "async_response", "async_save", "async_show_form",
}  # fmt: skip
# What a path opens, reads or writes with. Home Assistant objects hand paths back, so refused on any object.
FILE_METHODS = {
    "open", "read_text", "read_bytes", "write_text", "write_bytes", "touch", "unlink", "mkdir", "rmdir", "rename",
    "iterdir", "glob", "rglob", "readlink", "symlink_to", "hardlink_to", "chmod", "copy_into", "move_into",
}  # fmt: skip
# Interpreter internals that lead back to the builtins and every loaded module.
FRAME_ATTRS = {"gi_frame", "cr_frame", "ag_frame", "tb_frame", "f_back", "f_globals", "f_locals", "f_builtins"}
# A config entry's data or options can hold another integration's secrets, and hass.data holds every integration's
# objects: data is read only from the integration's own store, and hass.data as pinned below.
DATA_OWNERS = {"self", "store"}
# What reaches a file or another integration's data, held to the exact code it is in today: the panel's own folder
# served as its static path, its two storage keys, its own config entries and its own hass.data keys.
PINNED = {
    "Path": {"FRONTEND_DIR = Path(__file__).parent / 'frontend'"},
    "FRONTEND_DIR": {
        "FRONTEND_DIR = Path(__file__).parent / 'frontend'", "StaticPathConfig(static_url, str(FRONTEND_DIR), True)",
    },
    "StaticPathConfig": {"StaticPathConfig(static_url, str(FRONTEND_DIR), True)"},
    "Store": {
        "Store[dict[str, Any]]", "Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)",
        "Store(hass, CHANGES_STORAGE_VERSION, CHANGES_STORAGE_KEY, atomic_writes=True)",
    },
    "hass.config_entries.async_loaded_entries": {"hass.config_entries.async_loaded_entries(DOMAIN)"},
    "hass.data": {"hass.data[_READ]"},
    "hass.data.get": {"hass.data.get(_READ)"},
    "hass.data.setdefault": {"hass.data.setdefault(DOMAIN, {})"},
}  # fmt: skip
# The keys those pins name, each held to its one definition.
CONSTANTS = {
    "DOMAIN": "DOMAIN = 'environment_control'",
    "STORAGE_KEY": "STORAGE_KEY = DOMAIN",
    "CHANGES_STORAGE_KEY": "CHANGES_STORAGE_KEY = f'{DOMAIN}.changes'",
    "_READ": "_READ = f'{DOMAIN}_activity_read'",
}
MODULE_DUNDERS = {"__name__", "__file__"}


def _dunder(name: str) -> bool:
    return name.startswith("__") and name.endswith("__")


def _is_root(node: ast.AST) -> bool:
    return (isinstance(node, ast.Name) and node.id == "hass") or (
        isinstance(node, ast.Attribute) and node.attr in HASS_ROOTS
    )


def _bound_names(tree: ast.AST) -> set[str]:
    """Every name the file binds itself, so a builtin's name used for something of the file's own isn't checked."""
    out = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and not isinstance(node.ctx, ast.Load):
            out.add(node.id)
        elif isinstance(node, ast.arg):
            out.add(node.arg)
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            out.add(node.name)
        elif isinstance(node, ast.alias):
            out.add((node.asname or node.name).split(".")[0])
        elif isinstance(node, ast.ExceptHandler | ast.MatchAs | ast.MatchStar) and node.name:
            out.add(node.name)
    return out


def _imports(node: ast.Import | ast.ImportFrom, modules: dict[str, str]) -> list[str]:
    """Problems with one import; records each module object it binds, so its attributes can be held to the list."""
    out = []
    if isinstance(node, ast.Import):
        for alias in node.names:
            if alias.name not in ALLOWED_IMPORTS:
                out.append(f"imports {alias.name}, which isn't on the allowlist")
            elif "." in alias.name and not alias.asname:
                out.append(f"imports {alias.name} as a dotted name; take it with from")
            else:
                modules[alias.asname or alias.name] = alias.name
        return out
    if node.level > 1:
        return [f"imports from {'.' * node.level}{node.module or ''}, outside the integration"]
    if node.level == 1:
        return []
    for alias in node.names:
        full = f"{node.module}.{alias.name}"
        names = ALLOWED_IMPORTS.get(node.module or "", set())
        if full in ALLOWED_IMPORTS:
            modules[alias.asname or alias.name] = full
        elif alias.name not in names and "*" not in names:
            out.append(f"imports {alias.name} from {node.module}, which isn't on the allowlist")
    return out


def _attribute(node: ast.Attribute) -> list[str]:
    """Problems with one attribute, by its name and what it hangs off; getattr with a constant comes here too."""
    name, base = node.attr, node.value
    out = []
    if _dunder(name) or name in FRAME_ATTRS:
        out.append(f"uses .{name}, which reaches the interpreter's internals")
    elif name.startswith("_") and not (isinstance(base, ast.Name) and base.id == "self"):
        out.append(f"uses .{name}, a private attribute of something not its own")
    if name.startswith("async_") and name not in HA_ASYNC_API:
        out.append(f"calls .{name}, which isn't in the Home Assistant API it may call")
    if name in HASS_ATTRS and not _is_root(base):
        out.append(f"uses .{name} off something other than hass, as if it were hass")
    if name in LOOP_ATTRS:
        out.append(f"uses .{name}; the event loop opens sockets and runs processes")
    if name in FILE_METHODS:
        out.append(f"uses .{name}, which opens, reads or writes a file")
    owner = _is_root(base) or (isinstance(base, ast.Name) and base.id in DATA_OWNERS)
    if name == "options" or (name == "data" and not owner):
        out.append(f"reads .{name} off {ast.unparse(base)}; config-entry data can hold other integrations' secrets")
    return out


def _hass(node: ast.AST, parents: dict[ast.AST, ast.AST]) -> list[str]:
    """Problems with one use of hass: a chain off it must be listed whole, and hass alone may only be an argument."""
    top = node
    while isinstance(parents.get(top), ast.Attribute) and parents[top].value is top:
        top = parents[top]
    if top is not node:
        chain = ast.unparse(top)
        return [] if chain in HASS_API else [f"takes {chain} from hass, which isn't in its allowed API"]
    parent = parents.get(node)
    if not isinstance(getattr(node, "ctx", None), ast.Load):
        return []
    if (isinstance(parent, ast.Call) and node in parent.args) or isinstance(parent, ast.keyword):
        return []
    if isinstance(parent, ast.Assign) and parent.value is node and all(_is_root(t) for t in parent.targets):
        return []
    return [f"holds {ast.unparse(node)} other than as an argument, so what it is used for can't be checked"]


def _pinned(node: ast.AST, key: str, parents: dict[ast.AST, ast.AST]) -> list[str]:
    allowed, here = PINNED[key], node
    while here is not None:
        if ast.unparse(here) in allowed:
            return []
        if isinstance(here, ast.stmt):
            break
        here = parents.get(here)
    return [f"uses {key} other than as pinned, where it could reach a file or another integration's data"]


def check_file(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    bound, modules = _bound_names(tree), {}
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Import | ast.ImportFrom):
            found += [(line, p) for p in _imports(node, modules)]
    for node in ast.walk(tree):
        line, problems = getattr(node, "lineno", 0), []
        if isinstance(node, ast.Attribute):
            problems += _attribute(node)
            if isinstance(node.value, ast.Name) and node.value.id in modules:
                names = ALLOWED_IMPORTS[modules[node.value.id]]
                if node.attr not in names and "*" not in names:
                    problems.append(f"uses {modules[node.value.id]}.{node.attr}, which isn't on the allowlist")
            chain = ast.unparse(node)
            if chain in PINNED and not isinstance(parents.get(node), ast.Attribute):
                problems += _pinned(node, chain, parents)
        elif isinstance(node, ast.Name):
            parent = parents.get(node)
            if node.id in PINNED:
                problems += _pinned(node, node.id, parents)
            if node.id in CONSTANTS and not isinstance(node.ctx, ast.Load):
                definition = ast.unparse(parent) if isinstance(parent, ast.Assign) else None
                if definition != CONSTANTS[node.id]:
                    problems.append(f"defines {node.id} other than as pinned; it picks the data the backend reads")
            if isinstance(node.ctx, ast.Load):
                if node.id in modules and not (isinstance(parent, ast.Attribute) and parent.value is node):
                    problems.append(f"uses the module {modules[node.id]} other than through its listed names")
                if _dunder(node.id) and node.id not in MODULE_DUNDERS:
                    problems.append(f"uses {node.id}, which reaches the interpreter's internals")
                elif node.id in vars(builtins) and node.id not in bound and node.id not in MODULE_DUNDERS:
                    value = vars(builtins)[node.id]
                    error = isinstance(value, type) and issubclass(value, BaseException)
                    if node.id not in ALLOWED_BUILTINS and not error:
                        problems.append(f"uses the builtin {node.id}, which isn't on the allowlist")
        if _is_root(node):
            problems += _hass(node, parents)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {"getattr", "hasattr"}:
            attr = node.args[1] if len(node.args) > 1 else None
            if not (isinstance(attr, ast.Constant) and isinstance(attr.value, str)):
                problems.append(f"calls {node.func.id} with a name worked out at run time")
            elif _is_root(node.args[0]):
                problems.append(f"calls {node.func.id} on hass; write the attribute, so the chain is checked")
            else:
                problems += _attribute(ast.Attribute(value=node.args[0], attr=attr.value))
        found += [(line, p) for p in problems]
    return [f"{path}:{line}: {p}" for line, p in sorted(found)]


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    pkg = root / "custom_components" / "environment_control"
    problems = [p for f in sorted(pkg.rglob("*.py")) for p in check_file(f)]
    manifest = json.loads((pkg / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("requirements"):
        problems.append(f"manifest.json: requirements must be empty, found {manifest['requirements']}")
    for p in problems:
        print(f"FAIL {p}")
    print(f"backend safety: {'FAIL' if problems else 'PASS'} ({len(list(pkg.rglob('*.py')))} files)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
