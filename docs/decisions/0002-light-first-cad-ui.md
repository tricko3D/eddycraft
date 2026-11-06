# ADR-0002: Light-first desktop CAD interface

ProtoCad defaults to a neutral light engineering workspace. It uses a compact application bar, a tabbed command ribbon, an expandable assembly browser on the left, a full 3D canvas, an optional contextual inspector on the right, and a thin status bar.

The interface uses blue only for selected objects, active commands and focus. The physical board, copper pads and insulation maintain realistic material colours independently of the UI accent.

The existing wire extrusion/document model remains unchanged by the redesign. Only implemented operations are enabled. KiCad import, component manipulation, physical DRC and GLB export are marked as planned, not represented as functional.

At narrow viewport widths the side panels overlay rather than permanently reducing 3D canvas space. Panels are collapsible and resizable.

A command search (Ctrl+K) exposes implemented commands only. The rectangular S toolbar still exposes selection and manual routing.

The physical viewport is always 3D and remains the dominant region of the screen.
