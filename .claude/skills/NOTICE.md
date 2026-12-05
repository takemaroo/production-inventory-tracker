# Third-party skills

Several skills in this repository were written by someone else and installed unchanged. This file records where they come from and the licence they are under.

| Skill | Copies in this repository | Source |
|-------|---------------------------|--------|
| `grill-me` | `.claude/skills/grill-me/`, `.agents/skills/grill-me/` | `skills/productivity/grill-me/` in the GitHub repository [mattpocock/skills](https://github.com/mattpocock/skills) |
| `grilling` | `.claude/skills/grilling/`, `.agents/skills/grilling/` | `skills/productivity/grilling/` in the same repository |

- **Author:** Matt Pocock.
- **Licence:** MIT. The text below is the upstream `LICENSE` file, as fetched from <https://github.com/mattpocock/skills/blob/main/LICENSE> on 2026-11-26.
- **Install record:** `skills-lock.json` names the source and holds a hash of each installed skill. The skill folders are kept exactly as installed, so this notice lives here, outside them.

```text
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Brand skills (installed 2026-11-29)

| Skill | Copy in this repository | Source |
|-------|-------------------------|--------|
| `brand-context` | `.claude/skills/brand-context/` | `skills/brand-context/` in the GitHub repository [arnabbagxd/Brand-building-skills](https://github.com/arnabbagxd/Brand-building-skills) |
| `brand-identity` | `.claude/skills/brand-identity/` | `skills/brand-identity/` in the same repository |
| `brand-guidelines` | `.claude/skills/brand-guidelines/` | `skills/brand-guidelines/` in the same repository |
| `brand-voice` | `.claude/skills/brand-voice/` | `skills/brand-voice/` in the same repository |
| `brand-audit` | `.claude/skills/brand-audit/` | `skills/brand-audit/` in the same repository |

- **Version:** commit `4a0a8b5b7a0f64bf0fc551978a18a591670a5223` (2026-06-12). Only these five of the repository's 30 skills were installed (owner, Q118, decision #279). The folders are unchanged copies.
- **Licence:** MIT. The text below is the upstream `LICENSE` file at that commit. It names no copyright holder.
- **Brand file:** these skills look for `.agents/brand-context.md`. In this repository the brand file is `docs/brand.md` instead (owner, Q119); the `brand-designer` agent is told so.

```text
MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Logo design skill (not in this repository)

The `logo-design` skill ([kaankiziltug/logo-design-skill](https://github.com/kaankiziltug/logo-design-skill), commit `e9eaddc07895575253d6663320354a708f53e955`, 2026-11-13, MIT) is installed in the owner's user folder, `%USERPROFILE%\.claude\skills\logo-design\`, not here (owner, Q117). It bundles 1,432 logos of other companies as reference material; those are their owners' trademarks, the MIT licence does not cover them, and they must never be copied into this repository or imitated (upstream `TRADEMARKS.md`, kept beside the skill as `TRADEMARKS.upstream.md`).

## Review and audit skills from Ponytail (installed 2026-12-05)

| Skill | Copy in this repository | Source |
|-------|-------------------------|--------|
| `ponytail-review` | `.claude/skills/ponytail-review/` | `skills/ponytail-review/` in the GitHub repository [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) |
| `ponytail-audit` | `.claude/skills/ponytail-audit/` | `skills/ponytail-audit/` in the same repository |

- **Version:** commit `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` (2026-11-22, release 5.3.3). The folders are unchanged copies.
- **Not installed:** the Ponytail plugin, its hooks (session, subagent and prompt injection), its task-board ledger and webhook, and its coding-mode skill (owner, Q135, decision #304).
- **Also borrowed:** the "smallest complete change" order and the `shortcut: <limit>, <when to upgrade>` comment convention, paraphrased into the developer agents' instructions (owner, Q137, decision #306).
- **Licence:** MIT. The text below is the upstream `LICENSE` file at that commit.

```text
MIT License

Copyright (c) 2026 DietrichGebert

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
