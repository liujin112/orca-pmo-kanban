# Contributing to PMO Kanban

Thanks for helping improve PMO Kanban.

## Bugs

Open an issue with what happened, any error shown in the panel or editor, your Orca version, and OS.

## Changes

- Small fixes: open a pull request directly.
- Larger features: open an issue first so we can align on the design.
- Keep the repository strictly free of private or organization-specific defaults, bot names, hostnames, or file paths.
- If you add or change UI strings, update both English (`en`) and Simplified Chinese (`zh`) in `src/i18n.ts` (and keep `fr`/`ko` compiling cleanly).

## Before opening a pull request

```sh
npm ci
ORCA_VERSION=1.4.272 scripts/orca-types.sh .
npm run check
npm test
orca plugin validate . --json
```

## License

Contributions are under the [MIT License](LICENSE), like the rest of the project.
