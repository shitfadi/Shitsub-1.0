/* =========================================================
   SHITSUB - Batch settings
   Every number the batch feature uses is here. Change a value and
   upload this one file; no other file needs to be edited.
   ========================================================= */

const BATCH_CONFIG = {

    // Set to false to switch the whole Batch feature off (Single mode stays)
    ENABLED: true,
    SUBSOURCE_GAP_MS: 1500,   // pause between SubSource requests (its check needs a moment)
    SUBSOURCE_TRIES: 4,       // tries per request when SubSource says access denied
    SUBSOURCE_DEFAULT_EPISODES: 24,  // episode buttons shown when SubSource does not say how many there are
    SUBSOURCE_SEARCH: true,   // the "Search SubSource" button in Batch

    // How many API key slots the page shows (Key 1 + extra keys)
    MAX_KEYS: 4,

    // How many files one batch may hold, by the number of ACTIVE keys.
    // Index 0 = 1 key, index 1 = 2 keys, index 2 = 3 keys, index 3 = 4 keys
    MAX_FILES_BY_KEYS: [10, 16, 22, 30],

    // How many files are translated at the same time, by active keys
    FILES_AT_ONCE_BY_KEYS: [1, 2, 3, 4],

    // Gemini's daily limit for ONE model on ONE key. The page adds the
    // models together and shows "used / limit" for each key.
    DAILY_LIMIT_PER_MODEL: 500,

    // The daily limit resets at midnight in this time zone
    QUOTA_RESET_TIMEZONE: "America/Los_Angeles",

    // Warn (amber) when a key has used this share of its day
    DAILY_WARN_SHARE: 0.8,

    // ---- Time estimate (rough, shown before a batch starts) ----
    // Seconds one 800-line file takes on its own; scaled by the real line count
    SECONDS_PER_800_LINES: 28,
    // The estimate is shown as a range: low = estimate x LOW, high = x HIGH
    ESTIMATE_LOW: 0.85,
    ESTIMATE_HIGH: 1.3,
    // Requests one 800-line file needs (main + clean-up), used for the
    // "requests needed / left today" line
    REQUESTS_PER_800_LINES: 14,

    // ---- Zip and file names ----
    ZIP_NAME: "{show} S{season} Malayalam ShitSub",          // series
    ZIP_NAME_MOVIES: "Movies Batch {date} Malayalam ShitSub", // movies
    FILE_NAME_EPISODE: "{show} S{season}E{episode} Malayalam ShitSub",
    FILE_NAME_MOVIE: "{movie} Malayalam ShitSub",

    // ---- Keep the finished batch on the phone (History) ----
    HISTORY_DAYS: 14,
    HISTORY_MAX_BATCHES: 12,

    // Words removed from file names before the show name is read
    QUALITY_WORDS: [
        "2160p", "1080p", "720p", "480p", "4k", "uhd", "hdr", "hdr10", "dv",
        "web-dl", "webdl", "webrip", "web", "bluray", "blu-ray", "brrip", "bdrip",
        "hdrip", "hdtv", "dvdrip", "dvd", "cam", "hdcam", "ts",
        "x264", "x265", "h264", "h265", "hevc", "avc", "10bit", "8bit",
        "aac", "ac3", "dd5", "dd5.1", "ddp5", "ddp5.1", "atmos", "dts", "flac",
        "eng", "english", "subs", "subtitle", "subtitles", "srt",
        "proper", "repack", "extended", "uncut", "remastered", "amzn", "nf", "dsnp", "hmax", "hulu"
    ],

    // Style note shown on the batch start screen
    STORAGE: {
        MODE: "shitsub.mode",
        EXTRA_KEYS: "shitsub.extraKeys",
        DAILY: "shitsub.daily",
        LAST_TIMES: "shitsub.batchTimes",
        LAST_CHOICES: "shitsub.batchChoices"
    }
};
