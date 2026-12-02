[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/itserwe/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/itserwe/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram Solver

One program (`main.ts`, Node 22, stdlib only) that solves all 10 nonograms of a set in a single run: exact line solving to a fixed point, probing, and depth-first search with a deterministic work budget. Writes `/output/<id>/solution.txt` for every instance.

Local run on the practice set:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=../nonogram-solver-01-run-20261202-kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
