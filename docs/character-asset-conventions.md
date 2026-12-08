# Character asset conventions

Each shared character has a folder at `assets/characters/<id>/` and one `character.json`. The JSON maps a stable character ID/name to a reference image, default expression and angle, expression images, alternate angles, optional transparent clothing overlays, voice metadata, and supported animation presets.

Use original artwork and keep proportions, colors, and distinguishing details consistent across variants. Every image path in the character file uses the `shared:characters/<id>/<file>` syntax. A scene references only the stable character ID and may override expression, angle, clothing, scale, position, and animation.

The renderer draws the requested angle as a base image (falling back to the reference), overlays the requested transparent facial expression, and then draws an optional transparent clothing layer. This allows expression and angle variants to be combined. The `voice` entry describes a voice; actual spoken audio is supplied independently by a narration audio file.
