#!/usr/bin/env python3
"""Convert legacy schema-2 JSON .protobo to EddyCraft v1 .eddy.

Install: python -m pip install msgpack
Usage:   python scripts/convert-protobo.py path/to/project.protobo
         python scripts/convert-protobo.py old.protobo new.eddy
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

# Keep in sync with src-tauri/src/project_file.rs.
MAX_PAYLOAD = 32 * 1024 * 1024


def encode_project(source):
    import msgpack

    doc = json.loads(source.read_text(encoding="utf-8"))
    if not isinstance(doc, dict) or type(doc.get("schemaVersion")) is not int or doc["schemaVersion"] != 2:
        raise ValueError("Unsupported project schema (expected version 2)")
    # Reject NaN and infinities, which are not valid JSON project values.
    json.dumps(doc, allow_nan=False)
    payload = msgpack.packb(doc, use_bin_type=True)
    if len(payload) > MAX_PAYLOAD:
        raise ValueError("EddyCraft project is too large (32 MiB payload limit)")
    return b"EDDY\x01" + struct.pack("<I", len(payload)) + hashlib.sha256(payload).digest() + payload


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", type=Path, help="Legacy .protobo project")
    parser.add_argument("output", type=Path, nargs="?", help="Output .eddy path (default: beside source)")
    args = parser.parse_args()
    source = args.source
    output = args.output or source.with_suffix(".eddy")
    if source.suffix.lower() != ".protobo" or output.suffix.lower() != ".eddy":
        parser.error("Expected a .protobo source and a .eddy destination")
    try:
        data = encode_project(source)
        # Exclusive creation protects both existing projects and the original.
        with output.open("xb") as file:
            try:
                file.write(data)
                file.flush()
            except OSError:
                file.close()
                output.unlink(missing_ok=True)
                raise
    except ImportError:
        parser.exit(1, "Missing msgpack: python -m pip install msgpack\n")
    except (OSError, ValueError, OverflowError, TypeError) as error:
        parser.exit(1, f"Conversion failed: {error}\n")
    print(f"Converted {source} -> {output}")


if __name__ == "__main__":
    main()
