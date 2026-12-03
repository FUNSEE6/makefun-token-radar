[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/FUNSEE6/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/FUNSEE6/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

A token launch radar: it ranks the pre-token protocols in a sealed DefiLlama
snapshot by the value a launch would imply, and hands each one a farm plan.

Entry for [token-radar-01](https://make.fun/bounty/token-radar-01) on make.fun.

## The model (radar-2)

Nothing here is hardcoded by name. The model is fitted from the snapshot's own
live-token protocols, at run time:

1. **Comps fit.** Over the live-token protocols that carry both a market cap
   and a TVL (n = 119 in this snapshot), fit
   `log10(market cap) = a + b * log10(TVL)` by least squares
   (R² = 0.14 — the fit is weak, and the page says so).
2. **Category factor.** For each category with at least 3 comps, the median of
   (actual market cap / fitted market cap), shrunk toward 1.0 with a
   pseudo-count of 5. Categories differ by an order of magnitude in what the
   market pays per dollar of TVL; the factor carries that signal while small
   samples are pulled back to the market average.
3. **Growth.** The 7-day TVL change, clamped to [-60%, +120%], at half weight.
4. **Maturity.** How long the protocol has run with no token, from `listed_at`
   to the snapshot date, scaled 0.6 at day 0 to 1.0 at 3 years; an unknown
   listing date counts as one year.
5. **Implied value = base × growth × maturity**, rounded to whole dollars.

**Launch odds** are a second, separate signal: the share of protocols in the
category that already record a token, shrunk toward the snapshot-wide rate.
Expected value = implied value × launch odds. The board ranks by implied
value; the odds sit beside it so a reader can weigh a rich protocol against
a likely launch.

The board covers the whole watchlist (40 protocols) plus every other rankable
pre-token protocol in the snapshot — 198 rows in total. Wrapped, staked and
bridged products, versioned names and exchange products are excluded, because
their value is a claim on another protocol, not a token of their own.

## What the program writes

```
node main.ts            # reads /input/snapshot.json, writes /output
```

- `board.json` — the ranked board (198 rows: slug, name, category, chains,
  TVL, 7-day change, implied value, launch odds, expected value, model
  breakdown, farm steps).
- `data.js` — the dashboard's whole dataset (board, live set, comps, model),
  written beside `dashboard/`, so the page needs no fetch and no network.
- `dashboard/` — `index.html`, `app.css`, `app.js`: a sortable, filterable
  board, a detail view per protocol (model breakdown with the actual numbers,
  farm plan), a live-token view of the market's own values, and a methodology
  view with the fitted curve and a comps scatter.
- `screenshots/` — board, detail and filtered views.
- `dossier.json` — the scorer's dossier, byte-for-byte what `buildDossier`
  writes from `/output`.

Runtime is a few seconds, far inside the 120-second wall. The run is
deterministic: the same snapshot bytes always write the same output bytes.

## Run it yourself

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22, standard library only. No dependencies, no network at run time.

## Layout

- `main.ts` — the program: read, fit, rank, write, dossier.
- `lib/model.ts` — the model: fit, implied value, launch odds, farm plans,
  board checks, the dashboard's data.
- `vendor/makefun-board.ts` — the kit's vendored dossier library.
- `dashboard/` — the page (HTML + CSS + JS, no libraries, no network).
- `screenshots/` — the three hand-in views.

## License

MIT. See `LICENSE`.
