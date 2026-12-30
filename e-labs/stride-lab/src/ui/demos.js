/* ============================================================
   Stride Lab — the demo catalog.

   Two demos, and they answer different questions.

   The SYNTHETIC one answers "is the engine right?". Its runner was
   generated from a physical model, so the true cadence, contact time,
   trunk lean and foot-strike angle are known exactly and the report can
   be checked against them. Nothing else in the app can do that: for a
   filmed runner there is no ground truth to compare with, only another
   measurement.

   The FILMED one answers "what does this do with my video?". It is an
   ordinary phone recording: portrait, 32 fps, from the side of a
   treadmill whose post and rail cross the runner's legs, so a foot is out
   of sight around many of the landings. That is what most treadmill clips
   look like. The app has to carry the feet through what hides them, say
   where it did, and time contact from all the strides together because
   one stride at this frame rate is too coarse.

   Everything in `stated` below was SUPPLIED by the person filmed and is
   not measurable from the video. Height sets the pixels-to-meters scale,
   so a wrong value would silently rescale every distance in the report.
   The belt speed was not known for this clip; the app estimates it from
   the standing foot and says so. What the app was told is recorded here,
   in one place, so that it is separable from what the app worked out.
   ============================================================ */

export const DEMOS = [
    {
        id: 'synthetic',
        kind: 'synthetic',
        label: 'Synthetic runner',
        menuLabel: 'Demo — synthetic runner',
        summary: 'Generated from a physical model — the true answers are known.',
        /* generated at 240 fps: the demo should not also be demonstrating
           the frame-rate limit, which the filmed clip covers */
        fps: 240,
        durationS: 6
    },
    {
        id: 'treadmill',
        kind: 'video',
        label: 'Filmed on a treadmill',
        menuLabel: 'Demo — filmed on a treadmill',
        summary: 'A real phone clip, with the feet partly hidden by the treadmill.',
        src: './demo/treadmill-side.mp4',
        filename: 'treadmill-side.mp4',
        bytes: 4138561,

        /* What the recording IS, read back by the test suite with the app's
           own demuxer: coded 1280x962 with a 90 degree turn in the track
           header, so it displays 962x1280; 338 samples 19 ticks apart on a
           600-tick timescale, which is 31.58 fps. Scaled down from the phone
           original, frame for frame, without its sound or its metadata. */
        coded: { width: 1280, height: 962 },
        display: { width: 962, height: 1280 },
        rotationDeg: 90,
        fps: 31.58,
        durationS: 10.67,

        /* What the app is TOLD, by the person filmed. Not measurable here. */
        stated: {
            heightM: 1.68,
            massKg: 75,
            surface: 'treadmill',
            speedMs: null,      /* not known: read off the standing foot */
            view: 'auto'        /* deliberately not overridden: the automatic
                                   view classifier should be seen doing its job */
        },

        /* The window analyzed: the whole clip, fixed rather than proposed, so
           the demo gives the same answer twice. Below 60 fps contact is timed
           from every stride laid on top of the others, so all twenty count. */
        window: { startS: 0, endS: 10.65 }
    }
];

export const DEMO_BY_ID = Object.fromEntries(DEMOS.map(d => [d.id, d]));
