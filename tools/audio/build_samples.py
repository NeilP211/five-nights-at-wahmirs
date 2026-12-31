#!/usr/bin/env python3
"""Cut, clean and encode the game's recorded sounds from the CC0 downloads.

  python3 -I tools/audio/build_samples.py <cache_dir> <out_dir> <manifest.json>

<cache_dir> is the folder of raw downloads (one subfolder per source, see
SOURCES below). It is read as data only: every file is decoded by ffmpeg and
nothing in it is executed. <out_dir> receives the finished .mp3 files plus
index.json (what the game's loader reads: file sizes and loop points) and
CREDITS.md (the source list that ships beside them).
<manifest.json> receives the license record of every staged file.

Needs ffmpeg with libmp3lame, numpy and scipy. Nothing here is committed as
audio: the lead reviews the staged folder and commits it once.

Every sound is one function in RECIPES. A recipe returns float samples at
44.1 kHz (mono, or stereo for a non-positional bed) and names the level
family it belongs to; the family sets the peak or RMS target in LEVELS.
"""
import hashlib
import json
import os
import subprocess
import sys
import urllib.parse

import numpy as np
from scipy import signal

SR = 44100
CHECKED = '2026-12-30'        # when the license pages were read; a source added later carries its own date

# Level table for the files themselves (the engine's bus table sets the mix).
# kind 'peak': peak-normalize to the value. kind 'rms': RMS-normalize, then
# pull down if the peak would pass the ceiling.
LEVELS = {
    'creature_shot': ('peak', -1.5),          # steps, shrieks, roars, bells
    'creature_loop': ('rms', -20.0, -1.5),    # breath, growl, groan, drag
    'foley': ('peak', -3.0),                  # player steps, doors, pickups
    'foley_soft': ('peak', -9.0),             # crouch steps
    'body': ('peak', -3.0),                   # heartbeat, hurt, fall
    'body_loop': ('rms', -22.0, -2.0),        # panic breathing
    'weapon': ('peak', -1.0),
    'ui': ('peak', -6.0),
    'bed': ('rms', -26.0, -3.0),              # room tone, wind, dawn, static
    'house': ('peak', -3.0),                  # creaks, knocks, scratches, clock
    'sting': ('peak', -1.5),
    'thunder': ('rms', -19.0, -1.5),
}

FS = 'https://freesound.org/people/%s/sounds/%s/'
OGA = 'https://opengameart.org/content/%s'


def fs(sid, user, title, folder=None, checked=CHECKED):
    return dict(file='%s/%s-hq.mp3' % (folder or 'freesound_' + sid, sid), raw=None,
                url=FS % (user, sid), author=urllib.parse.unquote(user), title=title, license='CC0 1.0', site='Freesound', checked=checked)


def oga(folder, raw, member, slug, author, title):
    return dict(file='%s/%s' % (folder, member), raw='%s/%s' % (folder, raw) if raw else None,
                url=OGA % slug, author=author, title=title, license='CC0 1.0', site='OpenGameArt')


def kenney(pack, member, title):
    return dict(file='kenney_%s/x/Audio/%s' % (pack, member), raw='kenney_%s/pack.zip' % pack,
                url='https://kenney.nl/assets/%s' % pack, author='Kenney', title=title,
                license='CC0 1.0', site='Kenney')


RD_MW = ('oga_100-cc0-metal-and-wood-sfx', '100-CC0-wood-metal-SFX.zip', '100-cc0-metal-and-wood-sfx', 'rubberduck', '100 CC0 metal and wood SFX')
RD_S2 = ('oga_100-cc0-sfx-2', 'sfx_100_v2.zip', '100-cc0-sfx-2', 'rubberduck', '100 CC0 SFX #2')
RD_BF = ('oga_75-cc0-breaking-falling-hit-sfx', 'sfx_breaking_and_falling.zip', '75-cc0-breaking-falling-hit-sfx', 'rubberduck', '75 CC0 breaking falling hit sfx')
RPG = ('oga_rpg-sound-pack', 'rpg_sound_pack.zip', 'rpg-sound-pack', 'artisticdude', 'RPG Sound Pack')
FFL = ('oga_free-firearm-library', 'Prepared_SFX_Library.7z', 'the-free-firearm-sound-library',
       'Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney', 'The Free Firearm Sound Library')
QDOOR = ('oga_door-open-door-close-set', 'qubodup-DoorSet.7z', 'door-open-door-close-set', 'qubodup', 'Door Open, Door Close Set')
MOANS = ('oga_ghost-monster-voice-moaning-growling', 'qubodup-GhostMoans.zip', 'ghost-monster-voice-moaning-growling', 'qubodup', 'Ghost / Monster Voice Moaning Growling')
LOCKS = ('oga_door-lock-sounds', 'DoorLockSounds.zip', 'door-lock-sounds', 'Cough-E', 'Door Lock Sounds')
SHELLS = ('oga_shotgun-reload-sound-effects', 'shotgunsounds.zip', 'shotgun-reload-sound-effects', 'zer0_sol', 'Shotgun Reload Sound effects')
EERIE = ('oga_4-atmospheric-ghostly-loops', 'independent_nu_ljudbank-atmosphere_moody.7z', '4-atmospheric-ghostly-loops', 'Independent.nu', '4 Atmospheric Ghostly Loops')


def pack(p, member):
    return oga(p[0], p[1], member, p[2], p[3], p[4])


SOURCES = {
    # Freesound CC0 previews
    'steps_wood': fs('164315', 'Rickmk2', 'Footsteps on wooden flooring.wav', 'freesound_164315_preview'),
    'steps_tile': fs('50725', 'RutgerMuller', 'Footsteps on Tiles.wav'),
    'boots': fs('362777', 'taure', 'Walking_Wood.mp3'),
    'growl_breath': fs('486596', 'Karma-Ron', 'SFX - Dragon Low Growls Breathing.wav'),
    'scratches': fs('397127', 'fattirewhitey', 'SFX - Scratches on Wood.wav'),
    'demon_scream': fs('333832', 'nick121087', 'Demonic Woman Scream.wav'),
    'screech': fs('565024', 'Khrinx', 'Monster screech'),
    'cave_shriek': fs('580320', 'SamsterBirdies', 'Scary horror terror shriek'),
    'door_smash': fs('218890', 'qubodup', 'Door Smash 1'),
    'ship_bell': fs('353233', 'Sojan', 'Ship Bell Single Ring'),
    'jingle': fs('739753', 'Vrymaa', 'Bell - Japanese, small'),
    'static': fs('620124', 'Thimblerig', 'Interference Static.wav'),
    'feedback': fs('470111', 'JavierSerrat', 'Microphone feedback.wav'),
    'creaky_door': fs('393800', 'HowardV', 'short creaks creek creaky door open close.wav'),
    'knob': fs('216869', 'CastIronCarousel', 'Doorknob rattle 1.wav'),
    'heart': fs('551437', 'ZHR%C3%98', 'heartbeat.mp3'),
    'panic': fs('554307', 'casiba842', 'Scared Male Heavy Breathing'),
    'slams': fs('128103', 'Project_Trident', 'Wooden Floor Body Slams'),
    'swoosh': fs('59998', 'qubodup', 'Weapon Swing Air Sound'),
    'axe_chop': fs('536528', 'Smice_6', 'Chop Off Head With Axe.wav'),
    'keys': fs('267711', 'WeeJee_vdH', 'Picking Up Keys'),
    'paper': fs('489437', 'acarney2019', 'Paper Rustling.wav'),
    'pistol_room': fs('402789', 'acidsnowflake', 'Small pistol gunshot indoors'),
    'corridor': fs('558840', 'Kinoton', 'Room Tone, Corridor, Howling Wind'),
    'wind': fs('331892', 'squashy555', 'wind whistling spooky haunted howling'),
    'creaks': fs('502507', 'Rudmer_Rotteveel', 'Creaking Wood 4 Steps'),
    'floorboard': fs('802576', 'qubodup', 'Creaking Floorboards 04'),
    'knocks': fs('479333', 'khenshom', 'Angry door knocks - Wooden door.wav'),
    'dawn': fs('573080', 'squashy555', 'Dawn Chorus Birdsong'),
    'jumpscare': fs('587354', 'Breviceps', 'Jumpscare Scream'),
    'boy_breath': fs('260186', 'SpliceSound', 'Young boy, frightened breathing.wav'),
    # the storm
    'rain_heavy': fs('630424', 'KaleidacousticsAudio', 'Rain (Heavy)_From open window.wav', checked='2026-12-31'),
    'rain_glass': fs('648529', 'nicoproson', 'RAIN on glass window.wav', checked='2026-12-31'),
    'thunder_dry': fs('458015', 'seth-m', 'big thunder clap', checked='2026-12-31'),
    'thunder_near': fs('534023', 'Fission9', 'Thunderclap', checked='2026-12-31'),
    'thunder_valley': fs('690039', 'Videoguy64', 'Thunder clap.mp3', checked='2026-12-31'),
    'thunder_far': fs('195522', 'sarson', 'Distant Thunder.wav', checked='2026-12-31'),
    'thunder_long': fs('367702', 'BlueDelta', 'THUNDER long rumbling - no Rain - 4-CHANNEL-44kHz.wav', checked='2026-12-31'),
    # OpenGameArt CC0
    'ppq': pack(FFL, 'x/Prepared SFX Library/Walther PPQ/X_39P.wav'),
    'nova': pack(FFL, 'x/Prepared SFX Library/Nova/O_21P.wav'),
    'pistol_reload': oga('oga_handgun-reload-sound-effect', None, 'reload.wav', 'handgun-reload-sound-effect', 'zer0_sol', 'Handgun Reload Sound Effect'),
    'shell': pack(SHELLS, 'x/ShotgunSounds/First Shell.mp3'),
    'rack': pack(SHELLS, 'x/ShotgunSounds/Rack.mp3'),
    'snarls': oga('oga_monster-snarls', None, 'monster-snarls_0.ogg', 'monster-snarls', 'Darsycho', 'Monster Snarls'),
    'snarl_attack': oga('oga_monster-snarls', None, 'monster-snarl-attack.ogg', 'monster-snarls', 'Darsycho', 'Monster Snarls'),
    'moan2': pack(MOANS, 'x/qubodup-GhostMoans/wav/qubodup-GhostMoan02.wav'),
    'moan3': pack(MOANS, 'x/qubodup-GhostMoans/wav/qubodup-GhostMoan03.wav'),
    'moan5': pack(MOANS, 'x/qubodup-GhostMoans/wav/qubodup-GhostMoan05.wav'),
    'shade8': pack(RPG, 'x/RPG Sound Pack/NPC/shade/shade8.wav'),
    'shade9': pack(RPG, 'x/RPG Sound Pack/NPC/shade/shade9.wav'),
    'shade12': pack(RPG, 'x/RPG Sound Pack/NPC/shade/shade12.wav'),
    'ogre3': pack(RPG, 'x/RPG Sound Pack/NPC/ogre/ogre3.wav'),
    'rpg_swing': pack(RPG, 'x/RPG Sound Pack/battle/swing.wav'),
    'jiggle': pack(LOCKS, 'x/DoorLockSounds/LockedDoorHandleJiggle.wav'),
    'unlock': pack(LOCKS, 'x/DoorLockSounds/UnlockDoor.wav'),
    'bell_ding3': oga('oga_bell-dingschimes', None, 'bell_ding3.wav', 'bell-dingschimes', 'PWL', 'Bell dings/chimes'),
    'eerie3': pack(EERIE, 'x/atmosmoody/atmoseerie03.mp3.flac'),
    'eerie4': pack(EERIE, 'x/atmosmoody/atmoseerie04.mp3.flac'),
    'wet1': pack(RD_S2, 'x/sfx100v2_footstep_wet_01.ogg'),
    'wet2': pack(RD_S2, 'x/sfx100v2_footstep_wet_02.ogg'),
    'wet3': pack(RD_S2, 'x/sfx100v2_footstep_wet_03.ogg'),
    'metal_open': pack(RD_MW, 'x/metal_open_01.ogg'),
    'metal_slam': pack(RD_MW, 'x/metal_slam_01.ogg'),
    'metal_fall': pack(RD_MW, 'x/metal_falling_01.ogg'),
    'metal_hit': pack(RD_MW, 'x/metal_hit_01.ogg'),
    'wood_break1': pack(RD_MW, 'x/wood_breaking_01.ogg'),
    'wood_crack4': pack(RD_MW, 'x/wood_cracking_04.ogg'),
    'wood_break3': pack(RD_BF, 'x/bfh1_wood_breaking_03.ogg'),
    # Kenney CC0
    'plank1': kenney('impact-sounds', 'impactPlank_medium_001.ogg', 'Impact Sounds'),
    'plank3': kenney('impact-sounds', 'impactPlank_medium_003.ogg', 'Impact Sounds'),
    'punch1': kenney('impact-sounds', 'impactPunch_heavy_001.ogg', 'Impact Sounds'),
    'punch3': kenney('impact-sounds', 'impactPunch_heavy_003.ogg', 'Impact Sounds'),
    'woodmed2': kenney('impact-sounds', 'impactWood_medium_002.ogg', 'Impact Sounds'),
    'bell_heavy0': kenney('impact-sounds', 'impactBell_heavy_000.ogg', 'Impact Sounds'),
    'bell_heavy1': kenney('impact-sounds', 'impactBell_heavy_001.ogg', 'Impact Sounds'),
    'bell_heavy2': kenney('impact-sounds', 'impactBell_heavy_002.ogg', 'Impact Sounds'),
    'metal_heavy1': kenney('impact-sounds', 'impactMetal_heavy_001.ogg', 'Impact Sounds'),
    **{'carpet%d' % i: kenney('impact-sounds', 'footstep_carpet_00%d.ogg' % i, 'Impact Sounds') for i in (0, 1, 3)},     # 2 and 4 are copies of 1 and 3
    **{'concrete%d' % i: kenney('impact-sounds', 'footstep_concrete_00%d.ogg' % i, 'Impact Sounds') for i in range(4)},
    'k_creak2': kenney('rpg-audio', 'creak2.ogg', 'RPG Audio'),
    'k_chop': kenney('rpg-audio', 'chop.ogg', 'RPG Audio'),
    'k_click': kenney('rpg-audio', 'metalClick.ogg', 'RPG Audio'),
    'k_latch': kenney('rpg-audio', 'metalLatch.ogg', 'RPG Audio'),
    'k_leather': kenney('rpg-audio', 'handleSmallLeather.ogg', 'RPG Audio'),
    'k_cloth': kenney('rpg-audio', 'cloth2.ogg', 'RPG Audio'),
    'ui_switch': kenney('interface-sounds', 'switch_002.ogg', 'Interface Sounds'),
    'ui_tick2': kenney('interface-sounds', 'tick_002.ogg', 'Interface Sounds'),
    'ui_tick4': kenney('interface-sounds', 'tick_004.ogg', 'Interface Sounds'),
    'ui_max': kenney('interface-sounds', 'maximize_003.ogg', 'Interface Sounds'),
    'ui_min': kenney('interface-sounds', 'minimize_003.ogg', 'Interface Sounds'),
    'ui_glass': kenney('interface-sounds', 'glass_002.ogg', 'Interface Sounds'),
    'ui_confirm': kenney('interface-sounds', 'confirmation_001.ogg', 'Interface Sounds'),
    'ui_glitch1': kenney('interface-sounds', 'glitch_001.ogg', 'Interface Sounds'),
    'ui_glitch3': kenney('interface-sounds', 'glitch_003.ogg', 'Interface Sounds'),
    'ui_glitch4': kenney('interface-sounds', 'glitch_004.ogg', 'Interface Sounds'),
    'ui_error1': kenney('interface-sounds', 'error_001.ogg', 'Interface Sounds'),
    'ui_error4': kenney('interface-sounds', 'error_004.ogg', 'Interface Sounds'),
}
for _n, _d in (('open5', 'DoorOpen05'), ('open7', 'DoorOpen07'), ('open8', 'DoorOpen08'),
               ('close6', 'DoorClose06'), ('close7', 'DoorClose07'), ('close9', 'DoorClose09')):
    SOURCES[_n] = pack(QDOOR, 'x/qubodup-DoorSet/flac/qubodup-%s.flac' % _d)

CACHE = None
USED = set()          # source keys the current recipe touched


# ---------------------------------------------------------------- dsp helpers
def seg(key, t0=None, t1=None, ch=1):
    """Decode [t0, t1) seconds of a source to float samples at 44.1 kHz."""
    USED.add(key)
    path = os.path.join(CACHE, SOURCES[key]['file'])
    cmd = ['ffmpeg', '-nostdin', '-v', 'error']
    if t0:
        cmd += ['-ss', '%.4f' % t0]
    if t1 is not None:
        cmd += ['-t', '%.4f' % (t1 - (t0 or 0))]
    cmd += ['-i', path, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), 'pipe:1']
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype='<f4').astype(np.float64)
    return x.reshape(-1, ch) if ch > 1 else x


def n_of(sec):
    return int(round(sec * SR))


def fade(x, fin=0.003, fout=0.03):
    x = np.array(x, dtype=np.float64)
    a, b = min(n_of(fin), len(x) // 2), min(n_of(fout), len(x) // 2)
    if a > 0:
        w = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
        x[:a] = (x[:a].T * w).T
    if b > 0:
        w = 0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b)
        x[-b:] = (x[-b:].T * w).T
    return x


def filt(x, kind, f, order=2):
    sos = signal.butter(order, f, kind, fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def hp(x, f, order=2):
    return filt(x, 'highpass', f, order)


def lp(x, f, order=2):
    return filt(x, 'lowpass', f, order)


def peq(x, f, gain_db, q=1.0):
    """RBJ peaking EQ."""
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    b = [1 + al * a, -2 * np.cos(w), 1 - al * a]
    den = [1 + al / a, -2 * np.cos(w), 1 - al / a]
    return signal.lfilter(np.array(b) / den[0], np.array(den) / den[0], x, axis=0)


def rate(x, r):
    """Play at rate r (r < 1 is lower and longer), like a tape speed change."""
    n = max(8, int(round(len(x) / r)))
    return signal.resample(x, n, axis=0)


def gain(x, g_db):
    return x * 10 ** (g_db / 20)


def peak_db(x):
    return 20 * np.log10(max(float(np.abs(x).max()), 1e-9))


def rms_db(x):
    return 20 * np.log10(max(float(np.sqrt((np.asarray(x) ** 2).mean())), 1e-9))


def to_peak(x, db):
    return x * 10 ** ((db - peak_db(x)) / 20)


def mix(*parts):
    """mix((samples, gain_db, offset_s), ...) into one mono buffer."""
    n = max(len(x) + n_of(o) for x, g, o in parts)
    out = np.zeros(n)
    for x, g, o in parts:
        i = n_of(o)
        out[i:i + len(x)] += x * 10 ** (g / 20)
    return out


def cat(*parts):
    """Join buffers; a number is that many seconds of silence."""
    return np.concatenate([np.zeros(n_of(p)) if isinstance(p, (int, float)) else p for p in parts])


def excite(x, drive=6.0, amount=0.6, lo=110, hi=900, split=260):
    """Add harmonics of the low band so a small speaker can show the sound.

    The band under `split` Hz is waveshaped (odd and even harmonics), the
    result is band-limited to lo..hi and mixed back in.
    """
    low = lp(x, split, 4)
    ref = max(float(np.abs(low).max()), 1e-9)
    d = low / ref
    shaped = np.tanh(drive * d) + 0.5 * np.tanh(drive * d) ** 2
    harm = filt(shaped - shaped.mean(), 'bandpass', [lo, hi], 2)
    return x + amount * ref * harm


def env_decay(x, tau, hold=0.0):
    t = np.arange(len(x)) / SR
    return x * np.where(t < hold, 1.0, np.exp(-(t - hold) / tau))


def swell(x, up, down):
    """Slow rise over `up` seconds then a fall over the last `down` seconds."""
    n = len(x)
    e = np.ones(n)
    a, b = min(n_of(up), n), min(n_of(down), n)
    e[:a] = (np.arange(a) / a) ** 2
    e[n - b:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b))
    return (x.T * e).T


def soft_limit(x, ceiling_db=-1.0):
    c = 10 ** (ceiling_db / 20)
    return c * np.tanh(x / c)


def loopify(x, xf):
    """Crossfade the tail into the head: returns a body that loops seamlessly."""
    k = n_of(xf)
    body = np.array(x[:len(x) - k], dtype=np.float64)
    w = np.arange(k) / k
    a, b = np.sin(0.5 * np.pi * w), np.cos(0.5 * np.pi * w)
    body[:k] = (x[:k].T * a).T + (x[len(x) - k:].T * b).T
    return body


def event(key, t0, t1, pre=0.012, tail=0.12, fout=None):
    """One event from a source with a little air before and a faded tail."""
    x = seg(key, max(0.0, t0 - pre), t1 + tail)
    return fade(x, 0.004, fout if fout is not None else tail)


def hit(key, t0, length, tail=0.12):
    """A step or knock that must land on time: starts 8 ms before the first
    sample that reaches a fifth of the peak, so the impact is never late."""
    x = seg(key, max(0.0, t0 - 0.02), t0 + length + 0.25)
    on = int(np.argmax(np.abs(x) >= 0.2 * np.abs(x[:n_of(length + 0.02)]).max()))
    a = max(0, on - n_of(0.008))
    return fade(x[a:a + n_of(length)], 0.003, tail)


# ---------------------------------------------------------------- recipes
# Each recipe returns (samples, family) or (samples, family, {'loop': True}).
RECIPES = {}


def recipe(name):
    def deco(fn):
        RECIPES[name] = fn
        return fn
    return deco


def many(prefix, family, items, build):
    for i, it in enumerate(items, 1):
        RECIPES['%s_%d' % (prefix, i)] = (lambda it=it: (build(it), family))


# player steps: Rickmk2 walking on a wooden floor, RutgerMuller on tiles
many('step_wood', 'foley', [1.796, 2.474, 7.159, 40.179, 41.486],
     lambda t: peq(hp(hit('steps_wood', t, 0.30), 70), 2500, 3, 0.8))
many('step_soft', 'foley_soft', [2.998, 21.042, 22.309, 32.686],
     lambda t: lp(hp(hit('steps_wood', t, 0.28), 80), 3500))
many('step_tile', 'foley', [3.327, 3.697, 4.076, 6.031, 6.465],
     lambda t: hp(hit('steps_tile', t, 0.30), 90))

many('step_carpet', 'foley', (0, 1, 3), lambda i: fade(lp(hp(seg('carpet%d' % i), 70), 3000)[:n_of(0.3)], 0.002, 0.08))
many('step_stone', 'foley', range(4), lambda i: fade(hp(seg('concrete%d' % i), 80)[:n_of(0.35)], 0.002, 0.08))

# Cumshas: heavy bare steps (taure's boots plus a wet slap), growl-breathing
WET = ['wet1', 'wet2', 'wet3', 'wet2']
many('cumshas_step', 'creature_shot', list(zip([5.093, 6.989, 10.945, 14.467], WET, [1.0, 1.05, 0.95, 0.9])),
     lambda a: mix((excite(hp(hit('boots', a[0], 0.46, tail=0.18), 85), amount=0.9), 0, 0),
                   (fade(rate(seg(a[1]), a[2] * 0.8), 0.002, 0.08), -5, 0.004)))
many('wet_step', 'creature_shot', list(zip(['wet1', 'wet2', 'wet3'], [2.165, 9.119, 13.594])),
     lambda a: mix((fade(seg(a[0]), 0.002, 0.08), 0, 0.01),
                   (hp(hit('boots', a[1], 0.3), 120), -8, 0)))


@recipe('cumshas_breath_loop')
def _():
    x = seg('growl_breath', 44.45, 57.35)
    x = peq(peq(hp(x, 110, 4), 1200, 4, 0.8), 3000, 3, 0.9)
    return fade(x, 0.25, 0.3), 'creature_loop', {'loop': True}


@recipe('cumshas_drag_loop')
def _():
    x = rate(seg('scratches', 0.33, 3.95), 0.6)
    x = lp(hp(x, 130), 3200)
    return loopify(x, 0.4), 'creature_loop', {'loop': True}


@recipe('cumshas_spotted')
def _():
    return fade(seg('demon_scream', 0.05, 2.3), 0.004, 0.5), 'creature_shot'


@recipe('cumshas_lost')
def _():
    x = hp(seg('growl_breath', 66.55, 68.65), 150)
    return fade(x, 0.08, 0.6), 'creature_shot'


@recipe('cumshas_catch')
def _():
    return fade(hp(seg('screech', 2.40, 4.70), 90), 0.004, 0.3), 'creature_shot'


# Jeyan: stomps (boots a third lower, a plank knock, a splinter), its own snarl
JEY = [(2.165, 'plank1'), (7.772, 'plank3'), (12.801, 'plank1'), (16.517, 'plank3')]
def jeyan_step(a):
    x = mix((hp(rate(hit('boots', a[0], 0.26, tail=0.1), 0.7), 95), -3, 0),
            (fade(hp(rate(seg(a[1]), 0.85), 150), 0.002, 0.3), 2, 0.008),
            (fade(seg('wood_crack4'), 0.002, 0.05), -4, 0.03),
            (fade(seg('wood_break3'), 0.002, 0.2), -9, 0.05))
    x = peq(excite(x, amount=2.5), 700, 6, 0.7)
    # 6 dB of saturation: the thump keeps its weight but the body fills in
    return soft_limit(to_peak(x, 6.0), -1.0)


many('jeyan_step', 'creature_shot', JEY, jeyan_step)


@recipe('jeyan_growl_loop')
def _():
    x = rate(seg('snarls', 0.05, 9.35), 0.8)
    x = hp(x, 70)
    return fade(x, 0.05, 0.3), 'creature_loop', {'loop': True}


@recipe('jeyan_roar')
def _():
    x = rate(seg('snarl_attack', 12.58, 13.92), 0.74)
    low = rate(seg('snarls', 9.70, 11.2), 0.6)
    x = mix((x, 0, 0), (fade(low, 0.05, 0.5)[:len(x)], -7, 0))
    return fade(hp(x, 70), 0.02, 0.25), 'creature_shot'


@recipe('jeyan_crash')
def _():
    x = hp(seg('door_smash', 1.95, 4.3), 70)
    x = mix((excite(x, amount=1.4), 0, 0), (seg('wood_break1'), -3, 0.02), (seg('wood_break3'), -5, 0.14))
    return fade(x, 0.003, 0.8), 'creature_shot'


# shamblers: slowed human moans (qubodup) and the RPG pack's shade
def moan(key, r=1.0):
    return peq(hp(rate(seg(key), r), 150, 4), 700, 5, 0.9)


@recipe('shambler_groan_loop_1')
def _():
    return cat(0.15, fade(moan('moan2'), 0.05, 0.6), 1.5), 'creature_loop', {'loop': True}


@recipe('shambler_groan_loop_2')
def _():
    return cat(0.15, fade(moan('moan3', 1.12), 0.05, 0.6), 1.2), 'creature_loop', {'loop': True}


@recipe('shambler_groan_loop_3')
def _():
    a = fade(hp(rate(seg('shade12'), 0.7), 120), 0.02, 0.3)
    b = fade(hp(rate(seg('shade8'), 0.72), 120), 0.02, 0.4)
    return cat(0.1, a, 1.0, gain(b, -2), 1.6), 'creature_loop', {'loop': True}


@recipe('shambler_alert')
def _():
    return fade(hp(rate(seg('shade9'), 0.8), 120), 0.004, 0.3), 'creature_shot'


@recipe('shambler_hit')
def _():
    return fade(hp(rate(seg('ogre3'), 0.9), 110), 0.003, 0.15), 'creature_shot'


@recipe('shambler_death')
def _():
    return fade(moan('moan5', 0.85), 0.01, 0.7), 'creature_shot'


# Peal: Sojan's ship bell at three pitches, each with a jingle on the strike
PEAL = [(1.0, 1.093, 1.581), (1.122, 4.42, 5.029), (0.891, 9.369, 10.132)]
many('peal_bell', 'creature_shot', PEAL,
     lambda a: fade(mix((rate(seg('ship_bell', 0.10, 2.4), a[0]), 0, 0),
                        (fade(hp(seg('jingle', a[1], a[2]), 1500), 0.002, 0.2), -13, 0.0))[:n_of(2.0)], 0.002, 0.7))


@recipe('peal_catch')
def _():
    b = seg('ship_bell', 0.10, 2.4)
    x = mix((b, 0, 0), (rate(b, 1.06), -1, 0.03), (rate(b, 1.414), -2, 0.07),
            (fade(seg('jingle', 36.3, 38.2), 0.002, 0.5), -8, 0.0))
    return fade(x[:n_of(2.2)], 0.002, 0.8), 'creature_shot'


# Sickle: radio static bed, glitch bursts and a feedback squeal
@recipe('sickle_static_loop')
def _():
    return loopify(hp(seg('static', 0.5, 9.5), 200), 0.5), 'bed', {'loop': True}


def glitch(seed, blips):
    rng = np.random.RandomState(seed)
    st = to_peak(hp(seg('static', 4.0 + seed, 4.6 + seed), 300), -6)
    gate = np.repeat(rng.rand(len(st) // n_of(0.02) + 1) > 0.45, n_of(0.02))[:len(st)].astype(float)
    parts = [(fade(st * gate, 0.002, 0.05), 0, 0)]
    for i, k in enumerate(blips):
        parts.append((to_peak(seg(k), -4), 0, 0.03 + i * 0.09 + rng.rand() * 0.03))
    return fade(mix(*parts)[:n_of(0.5)], 0.001, 0.06)


RECIPES['sickle_glitch_1'] = lambda: (glitch(1, ['ui_glitch3', 'ui_error1', 'ui_glitch4', 'ui_glitch1']), 'creature_shot')
RECIPES['sickle_glitch_2'] = lambda: (glitch(2, ['ui_error4', 'ui_glitch4', 'ui_glitch3', 'ui_error1', 'ui_glitch1']), 'creature_shot')
RECIPES['sickle_glitch_3'] = lambda: (glitch(3, ['ui_glitch1', 'ui_glitch3', 'ui_error4']), 'creature_shot')


@recipe('sickle_screech')
def _():
    x = hp(seg('feedback', 36.40, 37.85), 250)
    return fade(mix((x, 0, 0), (to_peak(hp(seg('static', 20, 21.45), 300), -14), 0, 0)), 0.004, 0.25), 'creature_shot'


# doors: qubodup's set, HowardV's creaky door, Cough-E's lock, rubberduck's metal
many('door_open', 'foley', ['open5', 'open7', 'open8'], lambda k: fade(hp(seg(k), 70), 0.003, 0.15))
many('door_close', 'foley', ['close6', 'close7', 'close9'], lambda k: fade(hp(seg(k), 70), 0.003, 0.15))
many('door_creak', 'foley', [(3.342, 4.006), (4.809, 5.832), (10.132, 10.731)],
     lambda a: hp(event('creaky_door', a[0], a[1], pre=0.02, tail=0.12), 90))


@recipe('door_slam')
def _():
    return fade(excite(hp(seg('creaky_door', 7.0, 7.66), 60), amount=0.7), 0.003, 0.25), 'foley'


@recipe('door_locked_1')
def _():
    return fade(hp(seg('jiggle'), 120), 0.003, 0.08), 'foley'


@recipe('door_locked_2')
def _():
    return fade(hp(seg('knob'), 120), 0.003, 0.12), 'foley'


@recipe('key_turn')
def _():
    return fade(seg('unlock'), 0.002, 0.08), 'foley'


@recipe('gate_open')
def _():
    squeal = rate(seg('metal_open'), 0.7)
    x = mix((fade(squeal, 0.01, 0.2), 0, 0.0),
            (fade(rate(seg('metal_fall'), 0.8), 0.003, 0.5), -9, 0.15),
            (fade(rate(seg('metal_slam'), 0.75), 0.002, 0.3), -1, 1.45))
    return fade(hp(x, 70), 0.004, 0.2), 'foley'


# body: a heartbeat a laptop can play, panic breathing, a fall, a hit
@recipe('heartbeat')
def _():
    x = seg('heart', 2.92, 3.47)
    x = excite(hp(x, 55), drive=8, amount=4.0, lo=140, hi=800, split=200)
    x = peq(peq(x, 260, 6, 0.8), 600, 4, 0.8)
    return fade(x, 0.01, 0.15), 'body'


@recipe('breath_panic_loop')
def _():
    return loopify(hp(seg('panic', 17.0, 23.75), 150), 0.25), 'body_loop', {'loop': True}


@recipe('body_fall')
def _():
    x = mix((hp(seg('slams', 21.18, 21.95), 60), 0, 0), (hp(seg('slams', 27.52, 28.1), 60), -6, 0.22))
    return fade(excite(x, amount=0.6), 0.003, 0.2), 'body'


many('hurt', 'body', [('punch1', 12.64, 13.25), ('punch3', 2.80, 3.40)],
     lambda a: fade(mix((excite(hp(seg(a[0]), 110), amount=2.5), 0, 0),
                        (fade(hp(seg('panic', a[1], a[2]), 200), 0.02, 0.2), -2, 0.06)), 0.002, 0.15))

# weapons: the Free Firearm Sound Library shots with their outdoor tails cut
many('pistol_shot', 'weapon', [(10.640, -9), (6.425, -12)],
     lambda a: fade(mix((hp(seg('ppq', a[0], a[0] + 0.75), 60), 0, 0),
                        (env_decay(hp(seg('pistol_room', 1.235, 1.80), 80), 0.12), a[1], 0.004)), 0.001, 0.45))


@recipe('shotgun_blast')
def _():
    x = hp(seg('nova', 0.415, 1.75), 50)
    return fade(excite(x, amount=0.5, lo=90, hi=600), 0.001, 0.8), 'weapon'


@recipe('pistol_mag')
def _():
    return fade(seg('pistol_reload', 0.555, 0.80), 0.002, 0.05), 'weapon'


@recipe('pistol_slide')
def _():
    return fade(seg('pistol_reload', 1.015, 1.37), 0.002, 0.08), 'weapon'


@recipe('shotgun_shell')
def _():
    return fade(seg('shell', 0.345, 0.90), 0.003, 0.08), 'weapon'


@recipe('shotgun_rack')
def _():
    return fade(seg('rack', 0.615, 1.07), 0.003, 0.08), 'weapon'


@recipe('dry_fire')
def _():
    return fade(seg('k_click')[:n_of(0.22)], 0.001, 0.06), 'ui'


@recipe('axe_swing_1')
def _():
    return fade(hp(seg('swoosh'), 120), 0.004, 0.06), 'weapon'


@recipe('axe_swing_2')
def _():
    return fade(hp(rate(seg('rpg_swing'), 0.75), 120), 0.004, 0.06), 'weapon'


@recipe('axe_hit_1')
def _():
    return fade(excite(hp(seg('axe_chop', 0.015, 0.86), 70), amount=0.6), 0.002, 0.2), 'weapon'


@recipe('axe_hit_2')
def _():
    x = mix((hp(rate(seg('axe_chop', 0.015, 0.86), 1.12), 80), 0, 0), (seg('k_chop'), -5, 0.0))
    return fade(excite(x, amount=0.6), 0.002, 0.2), 'weapon'


# pickups, paper and the phone
@recipe('pickup_keys')
def _():
    return fade(seg('keys', 0.93, 1.52), 0.004, 0.15), 'foley'


@recipe('pickup_item')
def _():
    x = mix((to_peak(seg('k_cloth'), -6), 0, 0), (to_peak(seg('k_leather'), -4), 0, 0.05), (to_peak(seg('k_latch'), -12), 0, 0.2))
    return fade(x, 0.003, 0.1), 'foley'


@recipe('paper_1')
def _():
    return fade(seg('paper', 0.72, 1.62), 0.01, 0.2), 'foley'


@recipe('paper_2')
def _():
    return fade(seg('paper', 3.65, 4.16), 0.006, 0.12), 'foley'


@recipe('ui_click_1')
def _():
    return fade(seg('ui_switch')[:n_of(0.25)], 0.001, 0.08), 'ui'


@recipe('ui_click_2')
def _():
    return fade(rate(seg('ui_switch')[:n_of(0.25)], 1.12), 0.001, 0.08), 'ui'


@recipe('phone_raise')
def _():
    return fade(seg('ui_max'), 0.002, 0.04), 'ui'


@recipe('phone_lower')
def _():
    return fade(seg('ui_min'), 0.002, 0.04), 'ui'


@recipe('phone_ping')
def _():
    return fade(seg('ui_glass'), 0.001, 0.04), 'ui'


@recipe('cumbert_chime')
def _():
    return fade(lp(seg('ui_confirm'), 5000), 0.003, 0.08), 'ui'


# the house: room tone, wind, creaks, knocks, scratches, the clock, dawn
@recipe('room_tone_loop')
def _():
    return loopify(hp(seg('corridor', 20.0, 50.0, ch=2), 60), 2.0), 'bed', {'loop': True}


@recipe('wind_loop')
def _():
    return loopify(hp(seg('wind', 3.5, 29.5), 120), 2.0), 'bed', {'loop': True}


# the storm: heavy rain for the roof and walls, drops on glass for the nearest
# window, two near claps and three long rolls. The lowest rumble is cut and its
# harmonics added, so a laptop can play thunder at all.
@recipe('rain_loop')
def _():
    return loopify(hp(seg('rain_heavy', 24.0, 42.0, ch=2), 90), 2.0), 'bed', {'loop': True}


@recipe('rain_pane_loop')
def _():
    return loopify(hp(seg('rain_glass', 86.0, 99.5), 200), 1.5), 'bed', {'loop': True}


def thunder(key, t0, t1, fin=0.02):
    return fade(excite(hp(seg(key, t0, t1), 45), amount=1.2, lo=120, hi=700), fin, 2.5)


many('thunder_clap', 'thunder', [('thunder_dry', 0.0, 6.5), ('thunder_near', 0.0, 7.0)], lambda a: thunder(*a))
many('thunder_roll', 'thunder', [('thunder_valley', 7.2, 17.5), ('thunder_far', 4.6, 14.6), ('thunder_long', 0.0, 11.5)],
     lambda a: thunder(*a, fin=0.25))


CREAKS = [('creaks', 0.0, 0.74), ('creaks', 1.93, 2.62), ('creaks', 2.95, 4.0), ('creaks', 4.79, 5.8)]
many('creak', 'house', CREAKS, lambda a: fade(hp(seg(a[0], a[1], a[2]), 120), 0.01, 0.12))
RECIPES['creak_5'] = lambda: (fade(hp(seg('floorboard'), 120), 0.004, 0.1), 'house')
RECIPES['creak_6'] = lambda: (fade(hp(rate(seg('k_creak2'), 0.8), 150), 0.004, 0.1), 'house')
many('knock', 'house', [(3.30, 4.15), (15.10, 16.15)],
     lambda a: fade(lp(hp(seg('knocks', a[0], a[1]), 90), 2600), 0.004, 0.12))
many('scratch', 'house', [(4.88, 6.05), (6.38, 8.22)],
     lambda a: fade(hp(seg('scratches', a[0], a[1]), 150), 0.01, 0.15))


@recipe('clock_tick_loop')
def _():
    def tick(r, g):
        body = to_peak(lp(rate(seg('woodmed2'), r * 1.6), 1800), -10)
        click = to_peak(filt(rate(seg('ui_tick4'), r), 'bandpass', [700, 3500]), 0)
        return gain(fade(mix((click, 0, 0), (body[:n_of(0.12)], 0, 0)), 0.0005, 0.06), g)
    x = cat(0.02, tick(1.0, 0), 0.0)
    x = cat(x, 1.0 - len(x) / SR, tick(0.84, -2))
    return cat(x, 2.0 - len(x) / SR), 'house', {'loop': True}


@recipe('clock_strike')
def _():
    x = mix((rate(seg('bell_ding3'), 0.62), 0, 0), (rate(seg('bell_heavy1'), 0.8), -5, 0.0))
    return fade(x[:n_of(3.0)], 0.002, 1.3), 'house'


@recipe('dawn_chorus')
def _():
    x = hp(seg('dawn', 60.0, 86.0, ch=2), 200)
    return swell(x, 3.0, 4.0), 'bed'


# stings: a controlled jumpscare hit, a dread swell, a reveal, the spotted stab
@recipe('sting_jump')
def _():
    scream = env_decay(lp(seg('jumpscare', 0.305, 1.6), 6500), 0.3, hold=0.12)
    x = mix((scream, -3, 0), (hp(seg('slams', 0.47, 0.75), 60), 0, 0), (rate(seg('metal_heavy1'), 0.7), -4, 0.0))
    return fade(soft_limit(to_peak(x, 0), -1.0), 0.001, 0.4), 'sting'


@recipe('sting_dread')
def _():
    x = mix((seg('eerie3', 2.0, 8.5), 0, 0), (excite(seg('eerie4', 2.0, 8.5), amount=0.8), -3, 0))
    return swell(hp(x, 70), 3.2, 2.5), 'sting'


@recipe('sting_reveal')
def _():
    rise = swell(rate(seg('ship_bell', 0.10, 1.2), 0.5)[::-1], 1.6, 0.02)
    hit = mix((rate(seg('bell_ding3'), 0.5), 0, 0), (rate(seg('bell_heavy0'), 0.7), -3, 0))
    hit = to_peak(hit, 0)
    hit = hit[max(0, int(np.argmax(np.abs(hit) > 0.05)) - 40):][:n_of(2.4)]
    rise = gain(to_peak(rise, 0), -5)
    x = mix((rise, 0, 0), (hit, 0, len(rise) / SR - 0.05))
    return fade(x, 0.01, 1.2), 'sting'


@recipe('sting_spotted')
def _():
    b = seg('bell_heavy2')
    x = mix((rate(b, 1.5), 0, 0), (rate(b, 1.59), -1, 0.0), (seg('metal_hit'), -3, 0.0))
    return fade(x[:n_of(0.9)], 0.001, 0.4), 'sting'


# creature extras the existing loopAt and playAt names need
@recipe('screamer_shriek')
def _():
    return fade(hp(seg('cave_shriek', 0.15, 2.4), 150), 0.004, 0.7), 'creature_shot'


@recipe('whisper_loop')
def _():
    return loopify(hp(seg('boy_breath', 1.0, 7.8), 500), 0.3), 'creature_loop', {'loop': True}


# ---------------------------------------------------------------- output
def normalize(x, family, trim_db=0.0):
    spec = LEVELS[family]
    if spec[0] == 'peak':
        return to_peak(x, spec[1] + trim_db)
    x = x * 10 ** ((spec[1] - rms_db(x)) / 20)
    over = peak_db(x) - spec[2]
    if over > 0:
        # up to 5 dB of stray peaks are rounded off, the rest is turned down
        x = soft_limit(x * 10 ** (-max(0.0, over - 5.0) / 20), spec[2])
    return x * 10 ** (trim_db / 20)


def a_weight(x):
    f1, f2, f3, f4 = 20.598997, 107.65265, 737.86223, 12194.217
    p = [-2 * np.pi * f for f in (f1, f1, f2, f3, f4, f4)]
    z, pd, k = signal.bilinear_zpk([0, 0, 0, 0], p, (2 * np.pi * f4) ** 2, SR)
    sos = signal.zpk2sos(z, pd, k)
    _, h = signal.sosfreqz(sos, worN=[1000.0], fs=SR)
    sos[0, :3] /= abs(h[0])
    return signal.sosfilt(sos, x)


def measure(y):
    """Levels of a finished file, with the laptop-speaker proxy (180 Hz
    high-pass at 24 dB per octave) and the level of its first and last 2 ms."""
    small = hp(y, 180, 4)
    k = 8      # the very first and last samples: a click shows up here
    return {'peak_db': round(peak_db(y), 1), 'rms_db': round(rms_db(y), 1), 'rms_a_db': round(rms_db(a_weight(y)), 1),
            'laptop_loss_db': round(rms_db(y) - rms_db(small), 1),
            'laptop_loss_a_db': round(rms_db(a_weight(y)) - rms_db(a_weight(small)), 1),
            'head_db': round(peak_db(y[:k]), 1), 'tail_db': round(peak_db(y[-k:]), 1)}


def encode(x, path):
    ch = 1 if x.ndim == 1 else x.shape[1]
    kbps = '96k' if ch == 1 else '128k'
    cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', 'pipe:0',
           '-c:a', 'libmp3lame', '-b:a', kbps, '-ar', str(SR), '-map_metadata', '-1', '-id3v2_version', '0', path]
    subprocess.run(cmd, check=True, input=np.ascontiguousarray(x, dtype='<f4').tobytes())


def decode_file(path):
    cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1']
    return np.frombuffer(subprocess.run(cmd, check=True, capture_output=True).stdout, dtype='<f4').astype(np.float64)


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


PRE, POST = 0.15, 0.2     # loop files carry this much wrapped audio either side


def main():
    global CACHE
    CACHE, out_dir, manifest_path = sys.argv[1], sys.argv[2], sys.argv[3]
    only = set(sys.argv[4:])
    os.makedirs(out_dir, exist_ok=True)
    index_path = os.path.join(out_dir, 'index.json')
    index = json.load(open(index_path)) if only and os.path.exists(index_path) else {'files': {}}
    manifest = json.load(open(manifest_path)) if only and os.path.exists(manifest_path) else {'files': []}
    records = {r['file']: r for r in manifest['files']}
    hashes = {}
    for name in sorted(RECIPES):
        if only and name not in only:
            continue
        USED.clear()
        res = RECIPES[name]()
        x, family = res[0], res[1]
        opts = res[2] if len(res) > 2 else {}
        raw = np.asarray(x, dtype=np.float64)
        spec = LEVELS[family]
        ceiling = spec[1] if spec[0] == 'peak' else spec[2]
        entry, trim = {}, 0.0
        fname = name + '.mp3'
        path = os.path.join(out_dir, fname)
        for _ in range(4):      # mp3 can overshoot: re-encode lower until the decoded peak fits
            x = normalize(raw, family, trim)
            if opts.get('loop'):
                body = len(x)
                x = np.concatenate([x[body - n_of(PRE):], x, x[:n_of(POST)]])
                entry['loopStart'] = round(PRE, 5)
                entry['loopEnd'] = round(PRE + body / SR, 5)
            encode(x, path)
            y = decode_file(path)
            over = peak_db(y) - (ceiling + 0.5)
            if over <= 0:
                break
            trim -= over + 0.2
        entry.update(bytes=os.path.getsize(path), seconds=round(len(y) / SR, 3), channels=1 if x.ndim == 1 else 2)
        index['files'][fname] = entry
        srcs = []
        for key in sorted(USED):
            s = SOURCES[key]
            raw = os.path.join(CACHE, s['raw'] or s['file'])
            if raw not in hashes:
                hashes[raw] = sha256(raw)
            srcs.append({'source_url': s['url'], 'site': s['site'], 'author': s['author'], 'title': s['title'],
                         'license': s['license'], 'raw_download': os.path.relpath(raw, CACHE),
                         'raw_sha256': hashes[raw], 'member': s['file'] if s['raw'] else None})
        m = measure(y)
        records[fname] = {'file': fname, 'bytes': entry['bytes'], 'seconds': entry['seconds'], 'family': family,
                          'license': 'CC0 1.0', 'date_checked': min(SOURCES[k].get('checked', CHECKED) for k in USED), 'measured': m, 'sources': srcs}
        print('%-24s %-13s %6.2fs %7d B  peak %5.1f  rms %5.1f  rmsA %5.1f  laptop loss %4.1f (A %4.1f)  head %6.1f tail %6.1f'
              % (name, family, len(y) / SR, entry['bytes'], m['peak_db'], m['rms_db'], m['rms_a_db'],
                 m['laptop_loss_db'], m['laptop_loss_a_db'], m['head_db'], m['tail_db']))
    index['total_bytes'] = sum(f['bytes'] for f in index['files'].values())
    with open(index_path, 'w') as f:
        json.dump(index, f, indent=1, sort_keys=True)
    manifest = {'generated_by': 'tools/audio/build_samples.py', 'date_checked': CHECKED,
                'levels_dbfs': {k: list(v) for k, v in LEVELS.items()},
                'total_bytes': sum(r['bytes'] for r in records.values()),
                'files': [records[k] for k in sorted(records)]}
    with open(manifest_path, 'w') as f:
        json.dump(manifest, f, indent=1)
    write_credits(os.path.join(out_dir, 'CREDITS.md'), manifest)
    print('%d files, %d bytes' % (len(index['files']), index['total_bytes']))


def write_credits(path, manifest):
    """The source list that ships beside the files."""
    by_url = {}
    for rec in manifest['files']:
        for s in rec['sources']:
            by_url.setdefault(s['source_url'], (s, []))[1].append(rec['file'])
    lines = ['# Sound credits', '',
             'Every sound in this folder is cut from recordings released under CC0 1.0 (public domain',
             'dedication). No credit is required; this list is here so each file can be traced.',
             'Licenses were last checked on the source pages on %s, or later for sources added since. Built by tools/audio/build_samples.py.' % manifest['date_checked'], '']
    for url in sorted(by_url, key=lambda u: (by_url[u][0]['site'], by_url[u][0]['author'].lower(), u)):
        s, files = by_url[url]
        lines.append('- %s, "%s" (%s, CC0 1.0): %s' % (s['author'], s['title'], s['site'], url))
        lines.append('  used in: %s' % ', '.join(sorted(set(f[:-4] for f in files))))
    text = '\n'.join(lines) + '\n'
    assert '\u2014' not in text and '\u2013' not in text
    with open(path, 'w') as f:
        f.write(text)


if __name__ == '__main__':
    main()
