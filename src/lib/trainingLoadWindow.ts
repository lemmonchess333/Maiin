/**
 * The days of sessions the training-load model reads (`hybridTrainingLoad`):
 * twice fitness's 42-day time constant, so the oldest day still in it
 * weighs about an eighth. A caller hands the model every session in this
 * window, never a shorter range's (History's range pill), or the same
 * training reads a different form. Its own module so History can read the
 * window without loading the model, which its load card does lazily.
 */
export const TRAINING_LOAD_DAYS = 84;
