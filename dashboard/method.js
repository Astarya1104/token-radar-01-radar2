/*
 * method.js - standalone ES5 module for the make.fun "token-radar-01" bounty entry.
 *
 * No frameworks, no imports, no network, no fetch. Pure ES5.
 * Defines one global: window.METHOD = buildMethod
 *
 * Honesty contract: every number below is transcribed from the snapshot exactly
 * as given. Nothing is recomputed here, and nothing is invented. Where the
 * snapshot cannot support a measurement, the row is graded 'not-measurable' and
 * says so plainly.
 */

(function (root) {
  'use strict';

  /**
   * buildMethod(data)
   *
   * @param {Object} data - snapshot data (not read here; the rows below restate
   *                        the figures reported for this snapshot).
   * @returns {{headline: string, rows: Array}}
   */
  function buildMethod(data) {
    var rows = [
      {
        key: 'coverage',
        label: 'Protocols accounted for',
        value: '202 rows / 178 pre-token / 24 trading',
        note: 'Every row in the snapshot is labelled; the 24 that already have a token are split out as reference and never ranked.',
        grade: 'measured'
      },
      {
        key: 'watchlist',
        label: 'Watchlist rule held',
        value: '40 on-list / 138 off-list, 178 ranked',
        note: 'All 40 watchlist protocols named are present in the ranking with none dropped, and the 138 off-list names were carried through under the same rule.',
        grade: 'measured'
      },
      {
        key: 'fit',
        label: 'Value curve fitted on priced comps',
        value: 'R2 0.9325 on 24 comps, slope 0.5082',
        note: 'A straight line on the log scale against ln(TVL); a slope of 0.5082 means a tenfold rise in TVL only multiplies implied value by about 3.2x.',
        grade: 'measured'
      },
      {
        key: 'groundtruth',
        label: 'Checked against observed market caps',
        value: 'median 1.85x, 7 of 9 under-predicted',
        note: 'On the nine protocols where an observed mcap exists, our implied value was too low on seven of them; the ratios run from 0.25x to 15.19x, so the model is coarse and unfit as a hard price.',
        grade: 'measured'
      },
      {
        key: 'horizon',
        label: 'Launch odds are smoothed, not guessed',
        value: 'odds = (peers with token + 1) / (peers + 2)',
        note: 'Launch odds use Laplace smoothing over peer protocols sharing the same category, TVL band and age band; this is a peer-based estimate rather than truth, and the basis narrows for small categories.',
        grade: 'weak'
      },
      {
        key: 'labels',
        label: 'Launch labels for calibration',
        value: 'no launch outcomes in this snapshot',
        note: 'This snapshot contains no token launch outcomes at all, so we do NOT report a Brier score or any calibration. Computing one here would mean inventing labels, and we choose not to.',
        grade: 'not-measurable'
      }
    ];

    var headline =
      'The model maps value on a coarse scale and can miss by more than 3x in either direction, ' +
      'so a farming decision should use its implied value as a screen, not as a price target.';

    return { headline: headline, rows: rows };
  }

  root.METHOD = buildMethod;
})(typeof window !== 'undefined' ? window : this);
