# NFL Pick'em Tracker

A long-term NFL straight-up pick'em pool tracker designed to get more useful every week and every season.

## What this project tracks

- NFL games by season and week
- Home/away teams, final scores, and winners
- Moneylines for each team
- Vig-adjusted implied win probabilities
- Every pool player's pick for every game
- Weekly tiebreaker guesses and weekly winners
- Historical player profiles and tendencies

## Player profile ideas

Each player's profile can eventually show:

- Overall pick accuracy
- Chalk rate
- Underdog pick rate
- Average implied probability of selected teams
- Performance in close / coin-flip games
- Underdog hit rate
- Biggest successful upset pick
- Team-specific tendencies
- Pick similarity vs. other players
- Performance relative to market expectation
- Weekly and season history

## Data design principle

Raw historical data should remain separate from derived analytics. That way, new metrics can be added later without losing the original picks, odds, or results.

## Roadmap

1. Build a static dashboard suitable for GitHub Pages
2. Define JSON data structures for seasons, games, players, picks, and weekly results
3. Backfill 2026 Week 1
4. Add Week 2 and continue updating weekly
5. Build player profile pages and pool-wide analytics
6. Add strategic views for leverage, pick similarity, and likely opponent behavior

## Hosting

This project is intended to run as a static site on GitHub Pages.

## Historical market odds

2026 Weeks 2–7 include archived closing moneylines, raw implied percentages, and no-vig win percentages, with per-game provenance and secondary-source checks. See [market odds methodology and limitations](docs/market-odds.md). Validate with `python3 scripts/validate_market_odds.py`.

## Player-specific team affinity model

The weekly strategy model should use [the team-affinity overlay](scripts/team_affinity.js) alongside its market/chalk baseline. The [current derived profile and Sunday snapshot](data/2026/team-affinity-model.json) is separate from historical picks and original pregame projections.

Regenerate after adding new results:

```sh
node scripts/team_affinity.js --validate --project --self-test
```

The script outputs JSON; save the new output as a fresh derived snapshot if desired, preserving the previous forecasts. It canonicalizes JAX/JAC and WSH/WAS, excludes Rob and unanswered picks, and prefers paired no-vig closing prices when available. Only completed games are used from the current week. Proven loyalty or avoidance requires enough observations in **adverse-market** situations (underdog support or favorite fade), high overall consistency and excess relative to the other participants in the same games.

- Strong rules replace the player's baseline probability with a smoothed historical preference rate, not 0% or 100%.
- Lean rules blend the historical preference with the baseline; opposing team affinities are reconciled using their evidence and the baseline.
- Apply `adjustAway(baselineAwayProbability, player, away, home, profiles)` to individual predictions (probabilities as fractions). Use both baseline and affinity-adjusted ownership scenarios for simulation, not just one aggregate point forecast.
- Treat the rules as provisional behavioral patterns, not verified fan identities. Do not overwrite the recorded initial weekly projections or use post-kickoff picks to evaluate pre-kickoff forecasts.

Rolling Weeks 9–16 validation against a reproducible ridge-logistic market/team/player proxy baseline (1,901 held-out picks, 108 games): individual Brier score 0.1093 → 0.1053; log loss 0.3547 → 0.3455; aggregate game ownership MAE 9.45 → 10.40 percentage points. The overlay is helpful for predicting particular opponents, but the baseline remains important for aggregate ownership. Actual weekly win equity still depends on the live standings and the pool tiebreaker.
