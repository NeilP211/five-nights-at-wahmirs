#!/usr/bin/env python3
"""Measure the renders from tools/audio/measure.mjs and check the mix rules.

  python3 -I tools/audio/analyze.py <renders_dir> [table.txt]

Nobody on this project can listen, so the mix is judged by numbers:

  level      the loudest 125 ms of the render, A-weighted (dBA re full scale):
             how loud the sound is at its loudest
  laptop     the same after the laptop-speaker proxy, a 180 Hz high-pass at
             24 dB per octave (small speakers play nothing below it)
  loss       energy the proxy removes from the whole render, A-weighted and
             plain. A cue that lives in the sub-bass loses most of itself.
  over bed   laptop level minus the house bed's laptop level, and the best
             single third-octave band (a sound is heard as soon as one band
             clears the bed)

Rules checked at the end (exit code 1 if any fails):
  1. every threat cue loses under 6 dB through the proxy (A-weighted)
  2. Cumshas at 12 m is above the house bed
  3. phone and UI sounds sit 10 to 15 dB under the creature cues at 3 m
  4. the master never passes 0.98, gunshot over the bed and worst case included
  5. every threat cue is at least 6 dB louder at 3 m than at 12 m (distance
     reads) and still clears the bed at 12 m
"""
import json
import os
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

CEILING = 0.98


def db(v):
    return 20 * np.log10(max(float(v), 1e-10))


def a_sos(sr):
    f1, f2, f3, f4 = 20.598997, 107.65265, 737.86223, 12194.217
    p = [-2 * np.pi * f for f in (f1, f1, f2, f3, f4, f4)]
    z, pd, k = signal.bilinear_zpk([0, 0, 0, 0], p, (2 * np.pi * f4) ** 2, sr)
    sos = signal.zpk2sos(z, pd, k)
    _, h = signal.sosfreqz(sos, worN=[1000.0], fs=sr)
    sos[0, :3] /= abs(h[0])
    return sos


def rms(x):
    # x is (n, channels): power averaged over time and over the two ears
    return float(np.sqrt((x ** 2).mean()))


def fast_max(x, sr, win=0.125):
    """Loudest 125 ms window (RMS over both ears), stepping 25 ms."""
    n, hop = int(sr * win), int(sr * 0.025)
    if len(x) <= n:
        return rms(x)
    p = (x ** 2).mean(axis=1)
    c = np.concatenate([[0.0], np.cumsum(p)])
    w = (c[n::hop] - c[:-n:hop]) / n
    return float(np.sqrt(w.max()))


def fast_median(x, sr, win=0.125):
    n, hop = int(sr * win), int(sr * 0.025)
    p = (x ** 2).mean(axis=1)
    c = np.concatenate([[0.0], np.cumsum(p)])
    w = (c[n::hop] - c[:-n:hop]) / n
    return float(np.sqrt(np.median(w)))


BANDS = [200 * 2 ** (i / 3) for i in range(17)]     # third octaves, 200 Hz to 8 kHz


def band_levels(x, sr):
    """Third-octave levels (dB) of the loudest second of x."""
    mono = x.mean(axis=1)
    n = int(sr)
    if len(mono) > n:
        p = mono ** 2
        c = np.concatenate([[0.0], np.cumsum(p)])
        i = int(np.argmax(c[n:] - c[:-n]))
        mono = mono[i:i + n]
    f, P = signal.welch(mono, sr, nperseg=min(8192, len(mono)))
    df = f[1] - f[0]
    out = []
    for fc in BANDS:
        lo, hi = fc / 2 ** (1 / 6), fc * 2 ** (1 / 6)
        out.append(10 * np.log10(P[(f >= lo) & (f < hi)].sum() * df + 1e-20))
    return np.array(out)


def measure(path, skip=0.0):
    sr, x = wavfile.read(path)
    x = x.astype(np.float64)
    if x.ndim == 1:
        x = x[:, None]
    peak = float(np.abs(x).max())
    x = x[int(skip * sr):]
    A = a_sos(sr)
    hp = signal.butter(4, 180, 'highpass', fs=sr, output='sos')
    xa = signal.sosfilt(A, x, axis=0)
    xl = signal.sosfilt(hp, x, axis=0)
    xla = signal.sosfilt(A, xl, axis=0)
    return {
        'peak': round(peak, 4),
        'level_dba': round(db(fast_max(xa, sr)), 1),
        'laptop_dba': round(db(fast_max(xla, sr)), 1),
        'median_laptop_dba': round(db(fast_median(xla, sr)), 1),
        'leq_laptop_dba': round(db(rms(xla)), 1),
        'loss_a_db': round(db(rms(xa)) - db(rms(xla)), 1),
        'loss_db': round(db(rms(x)) - db(rms(xl)), 1),
        'bands': band_levels(xl, sr),
    }


def main():
    d = sys.argv[1]
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(d, 'table.txt')
    meta = json.load(open(os.path.join(d, 'meta.json')))
    m = {n: measure(os.path.join(d, n + '.wav'), meta[n].get('skip', 0)) for n in meta}
    lines, fails = [], []

    def say(s=''):
        lines.append(s)

    bed = m.get('house_bed')
    bed_level = bed['leq_laptop_dba'] if bed else None

    def over_bed(r):
        return (r['laptop_dba'] - bed_level, float((r['bands'] - bed['bands']).max())) if bed else (0.0, 0.0)

    say('AUDIO MEASUREMENT TABLE (levels in dBA re full scale, loudest 125 ms; laptop = after a 180 Hz 24 dB/oct high-pass)')
    say()
    if bed:
        say('house bed (room tone + wind + drone, after the fade-in): %.1f dBA, laptop %.1f dBA, loss %.1f dB A-weighted (%.1f plain)'
            % (db(10 ** (bed['leq_laptop_dba'] / 20) * 10 ** (bed['loss_a_db'] / 20)), bed_level, bed['loss_a_db'], bed['loss_db']))
        sb = m.get('synth_house_bed')
        if sb:
            say('  synth-only bed for comparison: laptop %.1f dBA, loss %.1f dB A-weighted (%.1f plain)' % (sb['leq_laptop_dba'], sb['loss_a_db'], sb['loss_db']))
    say()

    hdr = '%-26s %7s %7s %6s %6s %8s %8s   %7s %7s %6s %8s  %6s' % (
        'threat cue', '3m', '3m lap', 'lossA', 'loss', 'over bed', 'best bd', '12m', '12m lap', 'lossA', 'over bed', '3m-12m')
    for kind, title in (('threat', 'THREAT CUES, recorded (the game as shipped)'), ('synth', 'THREAT CUES, synthesizer fallback (no files loaded)')):
        say(title)
        say(hdr)
        cues = sorted({n[len(kind) + 1:-3] for n in m if n.startswith(kind + '_') and n.endswith('_3m')})
        for c in cues:
            a, b = m['%s_%s_3m' % (kind, c)], m.get('%s_%s_12m' % (kind, c))
            oa, ba = over_bed(a)
            ob, bb = over_bed(b)
            say('%-26s %7.1f %7.1f %6.1f %6.1f %+8.1f %+8.1f   %7.1f %7.1f %6.1f %+8.1f  %6.1f' % (
                c, a['level_dba'], a['laptop_dba'], a['loss_a_db'], a['loss_db'], oa, ba,
                b['level_dba'], b['laptop_dba'], b['loss_a_db'], ob, a['laptop_dba'] - b['laptop_dba']))
            if kind == 'threat':
                for dist, r, o, bd in (('3 m', a, oa, ba), ('12 m', b, ob, bb)):
                    if r['loss_a_db'] >= 6:
                        fails.append('rule 1: %s at %s loses %.1f dB through the laptop proxy' % (c, dist, r['loss_a_db']))
                    if max(o, bd) <= 0:
                        fails.append('rule 5: %s at %s does not clear the bed (%.1f dB, best band %.1f dB)' % (c, dist, o, bd))
                if a['laptop_dba'] - b['laptop_dba'] < 6:
                    fails.append('rule 5: %s is only %.1f dB louder at 3 m than at 12 m' % (c, a['laptop_dba'] - b['laptop_dba']))
                if c.startswith('cumshas') and ob <= 0:
                    fails.append('rule 2: %s at 12 m is %.1f dB against the bed' % (c, ob))
        say()

    threat3 = [m[n]['laptop_dba'] for n in m if n.startswith('threat_') and n.endswith('_3m')]
    ref = float(np.median(threat3)) if threat3 else 0.0
    say('creature reference: median laptop level of the threat cues at 3 m = %.1f dBA (range %.1f to %.1f)' % (ref, min(threat3), max(threat3)))
    say()

    def block(title, prefix, rule=None):
        say(title)
        say('%-30s %7s %7s %6s %6s %9s %9s' % ('sound', 'level', 'laptop', 'lossA', 'loss', 'vs creat', 'over bed'))
        for n in sorted(k for k in m if k.startswith(prefix)):
            r = m[n]
            o, _ = over_bed(r)
            delta = r['laptop_dba'] - ref
            say('%-30s %7.1f %7.1f %6.1f %6.1f %+9.1f %+9.1f' % (n[len(prefix):], r['level_dba'], r['laptop_dba'], r['loss_a_db'], r['loss_db'], delta, o))
            if rule and not (-15.5 <= delta <= -9.5):
                fails.append('rule 3: %s sits %.1f dB against the creature reference (wanted -10 to -15)' % (n, delta))
        say()

    block('PHONE AND UI (rule: 10 to 15 dB under the creature reference)', 'ui_', rule=True)
    block('SICKLE (in the phone)', 'threat_sickle_')
    block('BODY', 'body_')
    block('FOLEY', 'foley_')
    block('WEAPONS', 'weapon_')
    block('STINGERS', 'sting_')
    block('THE HOUSE', 'house_')
    block('SPACE (Cumshas breath at 3 m: open is the first table)', 'space_')

    say('MASTER CHAIN (ceiling %.2f)' % CEILING)
    worst = max(m, key=lambda n: m[n]['peak'])
    for n in sorted(k for k in m if k.startswith('scene_') or k.startswith('chain_')):
        say('%-30s peak %.3f' % (n, m[n]['peak']))
    say('%-30s peak %.3f (the highest peak of all %d renders)' % (worst, m[worst]['peak'], len(m)))
    if m[worst]['peak'] > CEILING:
        fails.append('rule 4: %s peaks at %.3f' % (worst, m[worst]['peak']))
    for n in ('scene_bed_gunshot', 'scene_worst_case'):
        if n not in m:
            fails.append('rule 4: %s was not rendered' % n)
    say()
    say('CHECKS')
    names = ['1 threat cues lose under 6 dB through the laptop proxy', '2 Cumshas at 12 m is above the house bed',
             '3 phone and UI sit 10 to 15 dB under the creature cues', '4 the master stays under %.2f' % CEILING,
             '5 threat cues fall at least 6 dB from 3 m to 12 m and still clear the bed']
    for i, nm in enumerate(names, 1):
        bad = [f for f in fails if f.startswith('rule %d:' % i)]
        say('%s  rule %s' % ('PASS' if not bad else 'FAIL', nm))
        for f in bad:
            say('      ' + f)
    text = '\n'.join(lines) + '\n'
    with open(out_path, 'w') as f:
        f.write(text)
    json.dump({n: {k: v for k, v in r.items() if k != 'bands'} for n, r in m.items()},
              open(os.path.splitext(out_path)[0] + '.json', 'w'), indent=1)
    sys.stdout.write(text)
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
