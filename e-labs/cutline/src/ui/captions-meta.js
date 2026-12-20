/* Labels for the speech models, kept apart from ai/whisper.js so that
   opening the Captions panel does not import the model loader. */
export const ASR_MODELS_META = {
    base: { label: 'Whisper base (multilingual)' },
    'base.en': { label: 'Whisper base.en (English, more accurate)' }
};
