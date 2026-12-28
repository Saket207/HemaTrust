# 08 Frontend guide

The website is React 19 with TypeScript, built with Vite. It has no UI kit. All styles are our own CSS.

## Folders in `frontend/src/`

| Folder | What is inside |
|---|---|
| `story/` | The landing page, told as a story: the problem, the danger, the solution |
| `manual/` | The user manual page |
| `shell/` | `routes.ts` (page names) and `Workspace.tsx` (the frame around the working pages) |
| `views/` | One file per working page |
| `components/` | Shared parts: navigation, forms, charts, status stamps, proof panels |
| `effects/` | 3D scenes and motion: blood tubes, blood cells, parallax, receipt printer, glass button |
| `demo/` | The in-browser demo server and the TypeScript copy of the engine |
| `services/` | `api.ts` (every call to the API) and `web3Service.ts` (MetaMask wallet and contract) |
| `context/` | Shared state: the signed-in user, the wallet, the info window |
| `styles/` | `tokens.css` (colours, fonts), `index.css` (base), `workspace/` (styles of the working pages) |
| `data/` | Texts for the info buttons and guides |
| `types/` | TypeScript types of the API answers |
| `utils/` | Small helpers: value names and units, example samples, the fingerprint |
| `abi/` | The function list and address of the smart contract |

Pictures and video are in `frontend/public/media/`.

## Pages

There is no router library. The page name is the part after `#` in the address, so every page has its own link.

| Address | Menu name | File | Login |
|---|---|---|---|
| `#home` or nothing | (logo) | `story/StoryPage.tsx` | no |
| `#manual` | User manual | `manual/ManualPage.tsx` | no |
| `#queue` | Samples | `views/QueueView.tsx`, and `views/CaseDetailView.tsx` for one case | yes |
| `#audit` | Audit log | `views/AuditExplorerView.tsx` | yes |
| `#vault` | Proof on chain | `views/OnChainVerifiedView.tsx` | yes |
| `#monitoring` | Accuracy | `views/ModelMonitoringView.tsx` | yes |
| `#limitations` | Limits | `views/LimitationsView.tsx` | yes |
| `#config` | Settings (only shown to the lab director) | `views/AdminConfigView.tsx` | yes |

An unknown name on the first load opens the story page.

## Add a page

1. Add its name to `ROUTES` in `shell/routes.ts`. If it needs a login, add it to `WORKSPACE_ROUTES` too.
2. Make the page in `views/`.
3. Show it in `shell/Workspace.tsx`: `{route === 'myname' && <MyView />}`. A page without login goes in `App.tsx`.
4. Add it to `TABS` in `components/Navbar.tsx`.
5. If it needs data, add a function to `services/api.ts`, and the same path to `demo/server.ts` so demo mode still works.
6. Run `npm run lint`.

## Look and design tokens

The look is a **1960s to 70s blood laboratory manual**: aged paper, dark ink, printed labels. Colours come from the subject.

| Token | Colour | Used for |
|---|---|---|
| `--paper`, `--paper-2`, `--paper-3` | `#F3E7D3`, `#E9D8BC`, `#FBF4E6` | Backgrounds |
| `--ink`, `--ink-soft` | `#221314`, `#6A5148` | Text |
| `--blood`, `--blood-deep` | `#B3121F`, `#6B0D18` | Main colour, "Locked" |
| `--night` | `#1D0A0D` | Dark sections |
| `--plasma` | `#E2AE3F` | "Needs review" (plasma is the yellow part of blood) |
| `--cap` | `#7C6BB0` | "First sample" (the real cap colour of a blood count tube) |
| `--safe` | `#2F6F62` | "Released", and nothing else |

Fonts: `--font-display` (Gloock) for headings, `--font-body` (Karla) for text, `--font-label` (Courier Prime) for printed labels and numbers.

Rules:

* Use the variables from `styles/tokens.css`. Do not write colour codes in components.
* A status is always colour **and** icon **and** word. Use `components/status.tsx`.
* Text is at least 16px, small labels at least 13px. Buttons are at least 44px high.
* Pages must work at 360px width with no sideways scroll.
* Every animation must stop when the user asks for less motion (`prefers-reduced-motion`).
* Icons come from `lucide-react`. No emoji.

## How data moves

`views` call a function in `services/api.ts`. That function adds the login token and calls the API. In development, Vite sends `/api` to `http://127.0.0.1:8000` (see `vite.config.ts`). In Docker, nginx does the same (see `nginx.conf`). When the API answers 401, the user is signed out.

## Demo mode

The demo build runs **without a server**. Use it to show the product from any static web host.

```bash
cd frontend
npm run dev:demo      # try it on your own computer
npm run build:demo    # make the files for a web host
```

* The files go to `frontend/dist/`, the same folder as the normal build.
* `frontend/.env.demo` sets `VITE_DEMO=1`, and `demo/isDemo.ts` reads it.
* `demo/server.ts` answers every call of `services/api.ts` in the browser, with the same paths, roles and error codes as the real API.
* `demo/engine.ts` is a TypeScript copy of the Python engine. It does the real calculation.
* All patients are made up. The blockchain is simulated and is always called "Demo chain (simulated)".
* No password is needed. The visitor picks a role.

When the Python engine, model, limits or accuracy numbers change, run these from the project root:

```bash
python scripts/export_demo_model.py
node frontend/src/demo/tests/run.mjs
```

The first command copies the new model and numbers into `demo/data/`. The second checks that both engines still give the same answers. If you changed code or constants in `ml/engine/`, change `demo/engine.ts` in the same way first.
