/** The SQLite dataset file inside a data directory. */
export const DATASET_FILENAME = 'blueprint.db';

/** SQLite sidecars that accompany a dataset file. */
export const DATASET_SIDECARS = ['-wal', '-shm', '-journal'] as const;

/** The dataset file and its sidecars, for removal loops. */
export const DATASET_SUFFIXES = ['', ...DATASET_SIDECARS] as const;
