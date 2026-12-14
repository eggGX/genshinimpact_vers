"""Render the original '風の決闘' battle loop. Requires NumPy and FFmpeg."""
from pathlib import Path
import subprocess
import wave
from tempfile import TemporaryDirectory

import numpy as np

RATE = 32000
BEAT = 60 / 110
CHORDS = [
    (38, 50, 53, 57, 64), (34, 46, 53, 57, 62), (43, 50, 55, 58, 62), (33, 45, 52, 55, 61),
    (38, 50, 53, 57, 64), (41, 48, 53, 57, 60), (36, 48, 52, 55, 62), (33, 45, 52, 57, 61),
    (34, 46, 53, 57, 62), (36, 48, 52, 55, 60), (38, 50, 53, 57, 62), (38, 48, 53, 57, 64),
    (43, 50, 55, 58, 62), (41, 48, 53, 57, 60), (40, 47, 52, 55, 62), (33, 45, 52, 57, 61),
    (38, 50, 53, 57, 64), (34, 46, 53, 57, 62), (43, 50, 55, 58, 62), (33, 45, 52, 55, 61),
    (38, 50, 53, 57, 62), (36, 48, 52, 55, 62), (34, 46, 53, 57, 62), (33, 45, 52, 55, 61),
]
# (beat, MIDI pitch, duration), with answering phrases rather than a fixed ostinato melody.
PHRASES = [
    [(0.5, 69, .5), (1, 74, 1.25), (2.5, 77, .4), (3, 76, .8)],
    [(0, 74, 1.6), (2, 69, .65), (3, 65, .75)],
    [(0, 67, .75), (1, 70, 1.2), (2.5, 74, .7), (3.5, 72, .42)],
    [(0, 69, 1.65), (2, 67, .75), (3, 64, .75)],
    [(0, 65, .65), (1, 69, .8), (2, 74, .8), (3, 72, .72)],
    [(0, 69, 1.5), (2, 72, .75), (3, 77, .8)],
    [(0, 79, .8), (1, 76, .75), (2, 74, .7), (3, 72, .72)],
    [(0, 73, 1.6), (2.5, 69, .75)],
    [(0, 77, 1.4), (1.75, 74, .6), (2.5, 70, 1.2)],
    [(0, 72, 1.2), (1.5, 76, .5), (2, 79, 1.4)],
    [(0, 81, 1.5), (1.75, 77, .6), (2.5, 76, .65), (3.25, 74, .6)],
    [(0, 72, 1.6), (2, 69, .75), (3, 65, .7)],
    [(0, 70, .7), (1, 74, .75), (2, 79, 1.35)],
    [(0, 77, .7), (1, 76, .7), (2, 72, 1.6)],
    [(0, 71, .8), (1, 67, .65), (2, 64, 1.4)],
    [(0, 69, 1.45), (2, 73, 1.1)],
    [(0, 74, .85), (1, 77, .45), (1.5, 76, .45), (2, 74, 1.3)],
    [(0, 70, .9), (1, 69, .7), (2, 65, 1.45)],
    [(0.5, 67, .45), (1, 70, .7), (2, 74, .85), (3, 77, .7)],
    [(0, 76, .9), (1, 73, .7), (2, 69, 1.5)],
    [(0, 74, .7), (1, 72, .75), (2, 69, .75), (3, 65, .7)],
    [(0, 67, .8), (1, 72, .7), (2, 76, 1.4)],
    [(0, 74, 1.45), (2, 70, .7), (3, 65, .65)],
    [(0, 64, .8), (1, 67, .75), (2, 69, 1.15)],
]
length = round(len(CHORDS) * 4 * BEAT * RATE)
mix = np.zeros((length, 2), dtype=np.float64)
rng = np.random.default_rng(4307)


def add(position, pitch, beats, level, pan, instrument):
    dur = beats * BEAT
    release = .13 if instrument in {'flute', 'strings'} else .075
    t = np.arange(round(RATE * (dur + release))) / RATE
    freq = 440 * 2 ** ((pitch - 69) / 12)
    phi = 2 * np.pi * freq * t
    tail = np.clip((dur + release - t) / release, 0, 1)
    if instrument == 'flute':
        ang = phi + .24 * np.minimum(t / .3, 1) * np.sin(2 * np.pi * 5.2 * t)
        env = np.minimum(t / .048, 1) * tail * (.91 + .09 * np.sin(2 * np.pi * 2.4 * t))
        signal = (np.sin(ang) + .19*np.sin(2*ang) + .15*np.sin(3*ang) + .035*np.sin(5*ang)) * env
    elif instrument == 'harp':
        tone = np.sin(phi)*np.exp(-3.8*t) + .46*np.sin(2*phi)*np.exp(-8*t) + .22*np.sin(3*phi)*np.exp(-11*t) + .13*np.sin(5.01*phi)*np.exp(-19*t)
        signal = tone * np.minimum(t / .008, 1) * tail
    elif instrument == 'strings':
        wave_a = np.sin(phi) + .31*np.sin(2*phi+.4) + .18*np.sin(3*phi) + .10*np.sin(4*phi+.6)
        wave_b = np.sin(phi*1.004) + .23*np.sin(phi*2.008+.8)
        signal = (wave_a*.65 + wave_b*.35) * np.minimum(t / .19, 1) * tail
    elif instrument == 'cello':
        signal = (np.sin(phi) + .38*np.sin(2*phi) + .16*np.sin(3*phi)) * np.minimum(t/.022,1)*np.exp(-2.5*t)*tail
    else:
        noise = rng.uniform(-1, 1, len(t))
        signal = (np.sin(phi - 4.2*np.exp(-28*t))*.8 + noise*.12)*np.exp(-24*t)*np.minimum(t/.004,1)*tail
    indices = (round(position*BEAT*RATE)+np.arange(len(t))) % length
    mix[indices,0] += signal*level*np.sqrt((1-pan)/2)
    mix[indices,1] += signal*level*np.sqrt((1+pan)/2)


for bar, ((root, *tones), melody) in enumerate(zip(CHORDS, PHRASES, strict=True)):
    beat = bar * 4
    for k,tone in enumerate(tones[:3]):
        add(beat, tone, 3.85, [.028,.018,.019][k], [-.43,.06,.42][k], 'strings')
    for offset,pitch in [(0,root),(1.5,root+12),(2.5,root),(3.5,root+7)]:
        add(beat+offset, pitch, .75, .125 if offset in (0,2.5) else .055, -.13, 'cello')
    for j,i in enumerate([0,2,1,3,2,1,3,2]):
        pitch = tones[i]+(12 if j in (3,6) else 0)
        add(beat+j*.5+.018*(j%2), pitch, .78, .081 if j%2==0 else .058, .28, 'harp')
    for offset,pitch,dur in melody:
        add(beat+offset, pitch, dur, .127 if bar not in range(8,16) else .142, -.14, 'flute')
        if (bar in range(8,16) or bar in range(20,24)) and dur >= 1:
            add(beat+offset+.27, pitch-12, dur-.17, .032, .36, 'harp')
    for offset in [0, 2.5] if bar % 4 != 3 else [0, 2, 3, 3.5]:
        add(beat+offset, 36 if offset==0 else 42, .36, .08 if offset==0 else .038, .03, 'drum')

dry=mix.copy()
for delay,gain in [(0.063,.12),(0.104,.105),(0.151,.083),(0.223,.072),(0.336,.045)]:
    mix += np.roll(dry[:,::-1],round(delay*RATE),axis=0)*gain
mix *= .63/np.max(np.abs(mix))
# Keep the compressed track gapless and avoid a transient at the cycle boundary.
out=Path(__file__).resolve().parent.parent/'public'/'audio'/'wind-duel.mp3'
out.parent.mkdir(parents=True,exist_ok=True)
with TemporaryDirectory() as temp:
    wav=Path(temp)/'mix.wav'
    with wave.open(str(wav),'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(np.round(mix*32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(wav),'-codec:a','libmp3lame','-b:a','80k',
                    '-metadata','title=Wind Duel','-metadata','artist=Original game music',str(out)],check=True)
