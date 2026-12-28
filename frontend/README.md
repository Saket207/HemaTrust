# Frontend

The HemaTrust website: the story page, the user manual and the working pages. Built with React 19, TypeScript and Vite.

## Layout

| Path | What is inside |
|---|---|
| `src/story/` | Landing page, told as a story |
| `src/manual/` | User manual |
| `src/shell/` | Page names and the frame of the working pages |
| `src/views/` | One file per working page |
| `src/components/` | Shared parts |
| `src/effects/` | 3D scenes and motion |
| `src/demo/` | In-browser demo server and the TypeScript copy of the engine |
| `src/services/` | Calls to the API and to the wallet |
| `src/styles/` | Design tokens and styles |
| `public/media/` | Pictures and video |

## Commands

Run inside `frontend/`.

```bash
npm install
npm run dev          # http://localhost:3000, needs the API on port 8000
npm run lint         # type check
npm run build        # normal build
npm run dev:demo     # demo version, needs no API
npm run build:demo   # demo build for any web host
```

More: [frontend guide](../docs/08-frontend-guide.md).
