// Tests always run against the dedicated test database, never the dev/preview one.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://tm:tm@localhost:5432/trustmatch_test';
process.env.RUN_JOBS = 'false';
process.env.STORAGE_DIR = './storage-test';
process.env.LOG_LEVEL = 'silent';
