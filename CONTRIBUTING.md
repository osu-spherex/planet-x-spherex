# Contributing to Watch the Sky Change

Thanks for helping. This is a web tool that shows how a patch of sky changes over time in NASA SPHEREx images,
so that anyone can spot stars that move or change brightness. It started as Team OSU's entry for the NASA Space Apps
Challenge 2026 and is now open to everyone.

You do not need to know astronomy to help. Many open issues are about the website, tests, documentation or
translation. Issues labelled **good first issue** are small and fully described; **help wanted** issues are larger
or need some judgement, and the issue says what a good answer looks like.

## Ways to help

| You like | Look at |
| --- | --- |
| Web front-end (React, TypeScript, CSS, accessibility) | [`frontend`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Afrontend) issues |
| Python, APIs, testing | [`backend`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Abackend) and [`tests`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Atests) issues |
| Writing, or reading Mongolian | [`documentation`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Adocumentation) and [`translation`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Atranslation) issues |
| Astronomy, image processing, statistics | [`science`](https://github.com/osu-spherex/planet-x-spherex/issues?q=is%3Aissue+is%3Aopen+label%3Ascience) issues |

Found a bug or have an idea that is not in the list? Open an issue first (there are templates), so that we can agree on
the approach before you spend time on it.

## Before you start on an issue

1. Comment on the issue to say you are taking it. A maintainer will assign it to you. If there is no pull request
   after two weeks we may hand it to someone else; just comment if you need more time.
2. One issue per pull request. Small pull requests are reviewed faster.

## Get it running

### The website only (about 2 minutes)

The five example objects are stored in this repository, so the site works without the backend and without internet
access to the archive. You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/<your-name>/planet-x-spherex.git   # your fork
cd planet-x-spherex/frontend
npm ci
npm run dev          # http://localhost:3000
```

`npm run dev` first copies the example cubes from `data/cubes/` into `frontend/public/cubes/` (this is
`deploy/copy-cubes.mjs`); that folder is ignored by git.

### The backend (for any other sky position)

You need Python 3.12 or newer.

```bash
python -m venv .venv
source .venv/bin/activate                 # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt   # also installs the data pipeline's packages
python -m uvicorn backend.app:app --port 8000   # http://127.0.0.1:8000/health
```

Then point the site at it: `cp frontend/.env.example frontend/.env.local` and restart `npm run dev`. Building a new
position downloads images from NASA's archive (IRSA) and takes one to two minutes.

## Run the checks

These are the same checks the CI runs on every pull request.

```bash
# frontend (from frontend/)
npm run typecheck
npm test                                  # about 2 minutes: some tests run the motion search on real cubes

# Python (from the repository root, with the virtual environment active)
python -m pytest tests backend/tests -q -m "not network"
```

`-m "not network"` leaves out the two tests that query IRSA. About 30 Python tests are skipped unless the original
SPHEREx cutouts (about 3 GB) have been downloaded with `python experiments/prefetch_cache.py`; you do not need them.

## Where things are

| Folder | What |
| --- | --- |
| `frontend/app/`, `frontend/components/`, `frontend/lib/`, `frontend/content/` | Pages, the position form, coordinate parsing, the object stories |
| `frontend/viewer/` | The image viewer: Images, Compare visits, Stack, Search and Measure tabs |
| `frontend/search/` | Shift-and-stack and the motion search, plain TypeScript with no UI |
| `backend/` | FastAPI service: builds a cube for any position from IRSA (`/api/cube`, `/api/measure`, `/api/catalog`) |
| `data/` | Python pipeline: archive query, cutouts, alignment, motion and brightness measurement |
| `data/cubes/` | Ready-made cubes of the five example objects (real SPHEREx data) |
| `tests/`, `backend/tests/` | Python tests. Frontend tests sit next to the code as `*.test.ts(x)` |
| `docs/` | Architecture and file formats, data releases, the motion search method |

Some of `docs/` is still in Mongolian, the team's working language; translating it is one of the open issues. Some
comments point to planning files (`CLAUDE.md`, `tasks/`, `docs/DECISIONS.md`) that were never published; you can
ignore those references.

## Conventions

- **English** for code, comments, commit messages and pull requests.
- **TypeScript** imports across folders use the `@/` alias (`import { stack } from "@/search/stack"`). Frontend tests
  run in Node; a test that needs a DOM starts with `// @vitest-environment jsdom`.
- The site uses **Next.js 16**, which differs from older versions: read `frontend/AGENTS.md` and the guides in
  `frontend/node_modules/next/dist/docs/` before writing page code.
- **Real data only.** The site never shows simulated images. Synthetic images are fine inside tests.
- **Tests with known answers stay fixed.** Some tests check the tool against published values, for example the
  catalogue motion of Barnard's Star. If your change makes one of them fail, the change is wrong, not the test. If you
  believe the expected value itself is wrong, say so in the issue with a source.
- **Plain words on the site.** It is for the public: explain a term the first time it appears, and prefer
  "brightness" to "flux" and "image" to "frame".

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make the change, add or update tests, and run the checks above.
3. Open the pull request and fill in the template: what changed, how you checked it, and `Closes #<issue>`. For a
   visible change, add a screenshot.
4. A maintainer reviews it, usually within a few days. Review comments are normal and not a rejection.

AI assistants are welcome (this project was built with one), but you are responsible for the change: you should be
able to explain every line of it in review.

## License

By contributing you agree that your contribution is released under the [MIT License](LICENSE) of this repository.
