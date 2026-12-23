import { describe, expect, test } from "bun:test";

import {
  parseTimelinePayload,
  parseTweetResult,
  snowflakeToMs,
  timelineSource,
} from "@/lib/timeline";

function user(name: string, handle: string, extra: Record<string, unknown> = {}) {
  return {
    result: {
      __typename: "User",
      rest_id: `u-${handle}`,
      core: { name, screen_name: handle },
      avatar: { image_url: `https://pbs.twimg.com/profile_images/${handle}.jpg` },
      verification: { is_blue_verified: true },
      ...extra,
    },
  };
}

function tweet(overrides: Record<string, unknown> = {}) {
  return {
    __typename: "Tweet",
    rest_id: "100",
    core: { user_results: user("Ada Lovelace", "ada") },
    details: {
      full_text: "Hello world",
      created_at_ms: 1_700_000_000_000,
    },
    counts: { favorite_count: 12, reply_count: 3, retweet_count: 4, bookmark_count: 5 },
    views: { count: "987" },
    legacy: { lang: "en" },
    media_entities2: [],
    url_entities: [],
    ...overrides,
  };
}

function pageWith(entries: unknown[]) {
  return {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [{ __typename: "TimelineAddEntries", entries }],
        },
      },
    },
  };
}

describe("parseTweetResult", () => {
  test("normalizes author, text, timestamp, metrics and language", () => {
    const post = parseTweetResult(tweet());
    expect(post).not.toBeNull();
    expect(post?.id).toBe("100");
    expect(post?.author).toEqual({
      id: "u-ada",
      name: "Ada Lovelace",
      handle: "ada",
      avatarUrl: "https://pbs.twimg.com/profile_images/ada.jpg",
      verified: true,
    });
    expect(post?.text).toBe("Hello world");
    expect(post?.createdAt).toBe(1_700_000_000_000);
    expect(post?.lang).toBe("en");
    expect(post?.metrics).toEqual({ likes: 12, replies: 3, reposts: 4, bookmarks: 5, views: 987 });
  });

  test("prefers note text, expands its t.co links and keeps quoted tweets", () => {
    const noteText = "A long post: https://t.co/abc and https://t.co/pic";
    const urlStart = noteText.indexOf("https://t.co/abc");
    const picStart = noteText.indexOf("https://t.co/pic");
    const post = parseTweetResult(
      tweet({
        rest_id: "101",
        details: { full_text: "Short https://t.co/zzz", created_at_ms: 1_700_000_000_001 },
        note_tweet: {
          note_tweet_results: {
            result: {
              __typename: "NoteTweet",
              text: noteText,
              entity_set: {
                urls: [
                  {
                    url: "https://t.co/abc",
                    expanded_url: "https://example.com/post",
                    display_url: "example.com/post",
                    indices: [urlStart, urlStart + "https://t.co/abc".length],
                  },
                ],
              },
            },
          },
        },
        media_entities2: [
          {
            type: "photo",
            id_str: "m1",
            media_url_https: "https://pbs.twimg.com/media/m1.jpg",
            ext_alt_text: "A diagram",
            original_info: { width: 1200, height: 800 },
            indices: [picStart, picStart + "https://t.co/pic".length],
          },
        ],
        url_entities: [
          {
            url: "https://t.co/abc",
            expanded_url: "https://example.com/post",
            display_url: "example.com/post",
            indices: [urlStart, urlStart + "https://t.co/abc".length],
          },
        ],
        quoted_tweet_results: {
          result: tweet({
            rest_id: "200",
            core: { user_results: user("Grace Hopper", "grace") },
            details: { full_text: "Quoted wisdom", created_at_ms: 1_600_000_000_000 },
            counts: { favorite_count: 1, reply_count: 0, retweet_count: 0 },
            views: undefined,
          }),
        },
      }),
    );
    expect(post?.text).toBe("A long post: https://example.com/post and");
    expect(post?.links).toEqual([
      { url: "https://example.com/post", display: "example.com/post", short: "https://t.co/abc" },
    ]);
    expect(post?.media).toEqual([
      {
        id: "m1",
        kind: "photo",
        url: "https://pbs.twimg.com/media/m1.jpg",
        alt: "A diagram",
        width: 1200,
        height: 800,
        videoUrl: null,
        durationMs: null,
      },
    ]);
    expect(post?.quoted).toEqual({
      id: "200",
      author: {
        id: "u-grace",
        name: "Grace Hopper",
        handle: "grace",
        avatarUrl: "https://pbs.twimg.com/profile_images/grace.jpg",
        verified: true,
      },
      text: "Quoted wisdom",
      createdAt: 1_600_000_000_000,
      media: [],
      links: [],
    });
  });

  test("picks the highest-bitrate mp4 for videos and handles GIFs", () => {
    const post = parseTweetResult(
      tweet({
        rest_id: "102",
        media_entities2: [
          {
            type: "video",
            id_str: "v1",
            media_url_https: "https://pbs.twimg.com/poster.jpg",
            original_info: { width: 640, height: 360 },
            video_info: {
              duration_millis: 6800,
              variants: [
                {
                  content_type: "application/x-mpegURL",
                  url: "https://video.twimg.com/playlist.m3u8",
                },
                {
                  content_type: "video/mp4",
                  bitrate: 256000,
                  url: "https://video.twimg.com/low.mp4",
                },
                {
                  content_type: "video/mp4",
                  bitrate: 2176000,
                  url: "https://video.twimg.com/high.mp4",
                },
              ],
            },
          },
          {
            type: "animated_gif",
            id_str: "g1",
            media_url_https: "https://pbs.twimg.com/gif.jpg",
            video_info: {
              variants: [
                { content_type: "video/mp4", bitrate: 0, url: "https://video.twimg.com/gif.mp4" },
              ],
            },
          },
        ],
      }),
    );
    expect(post?.media.map((item) => item.kind)).toEqual(["video", "gif"]);
    expect(post?.media[0]).toMatchObject({
      url: "https://pbs.twimg.com/poster.jpg",
      videoUrl: "https://video.twimg.com/high.mp4",
      durationMs: 6800,
      width: 640,
      height: 360,
    });
    expect(post?.media[1].videoUrl).toBe("https://video.twimg.com/gif.mp4");
  });

  test("unwraps TweetWithVisibilityResults and falls back to snowflake time", () => {
    const wrapped = {
      __typename: "TweetWithVisibilityResults",
      tweet: {
        __typename: "Tweet",
        rest_id: "1700000000000000000",
        core: { user_results: user("Bob", "bob") },
        details: { full_text: "Visible tweet" },
      },
    };
    const post = parseTweetResult(wrapped);
    expect(post?.id).toBe("1700000000000000000");
    expect(post?.createdAt).toBe(1694146559129);
    expect(snowflakeToMs("2135389916154720755")).toBe(1797951604294);
    expect(post?.metrics).toEqual({ likes: 0, replies: 0, reposts: 0, bookmarks: 0, views: null });
  });

  test("returns null for tombstones and empty results", () => {
    expect(parseTweetResult({ __typename: "TweetTombstone" })).toBeNull();
    expect(
      parseTweetResult({ __typename: "Tweet", rest_id: "1", details: { full_text: "" } }),
    ).toBeNull();
    expect(parseTweetResult(null)).toBeNull();
  });
});

describe("parseTimelinePayload", () => {
  test("reads tweets and the bottom cursor from a bookmark timeline page", () => {
    const payload = pageWith([
      {
        entry_id: "tweet-100",
        content: {
          __typename: "TimelineTimelineItem",
          itemContent: {
            __typename: "TimelineTweet",
            tweet_results: { result: tweet() },
          },
        },
      },
      {
        entry_id: "tweet-101",
        content: {
          __typename: "TimelineTimelineItem",
          itemContent: {
            __typename: "TimelineTweet",
            tweet_results: {
              result: tweet({
                rest_id: "101",
                details: { full_text: "Second", created_at_ms: 1_700_000_000_002 },
              }),
            },
          },
        },
      },
      {
        entry_id: "cursor-top-1",
        content: { __typename: "TimelineTimelineCursor", cursor_type: "Top", value: "TOP" },
      },
      {
        entry_id: "cursor-bottom-1",
        content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value: "BOTTOM" },
      },
    ]);
    const page = parseTimelinePayload(payload);
    expect(page.tweets.map((t) => t.id)).toEqual(["100", "101"]);
    expect(page.cursor).toBe("BOTTOM");
    expect(timelineSource(payload)).toBe("bookmarks");
  });

  test("parses timeline modules and deduplicates tweets, while ignoring Likes as a source", () => {
    const likes = {
      data: {
        user_result_by_rest_id: {
          result: {
            favorites_by_time_timeline_v2: {
              timeline: {
                instructions: [
                  {
                    __typename: "TimelineAddEntries",
                    entries: [
                      {
                        entry_id: "tweet-1",
                        content: {
                          __typename: "TimelineTimelineItem",
                          itemContent: {
                            tweet_results: { result: tweet({ rest_id: "1" }) },
                          },
                        },
                      },
                      {
                        entry_id: "tweet-1-dup",
                        content: {
                          __typename: "TimelineTimelineItem",
                          itemContent: {
                            tweet_results: { result: tweet({ rest_id: "1" }) },
                          },
                        },
                      },
                      {
                        entry_id: "module-1",
                        content: {
                          __typename: "TimelineTimelineModule",
                          items: [
                            {
                              entry_id: "module-item-1",
                              item: {
                                itemContent: {
                                  tweet_results: { result: tweet({ rest_id: "2" }) },
                                },
                              },
                            },
                          ],
                        },
                      },
                      {
                        entry_id: "tombstone",
                        content: {
                          __typename: "TimelineTimelineItem",
                          itemContent: {
                            tweet_results: { result: { __typename: "TweetTombstone" } },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    };
    const page = parseTimelinePayload(likes);
    expect(page.tweets.map((t) => t.id)).toEqual(["1", "2"]);
    expect(page.cursor).toBeNull();
    expect(timelineSource(likes)).toBeNull();
  });

  test("splits plain-text URL fallback and removes media placeholders by literal match", () => {
    const post = parseTweetResult(
      tweet({
        details: { full_text: "Read https://t.co/link and watch https://t.co/vid" },
        url_entities: [
          {
            url: "https://t.co/link",
            expanded_url: "https://docs.example.org/guide",
            display_url: "docs.example.org/guide",
          },
        ],
        media_entities2: [
          {
            type: "video",
            id_str: "v9",
            url: "https://t.co/vid",
            media_url_https: "https://pbs.twimg.com/poster9.jpg",
          },
        ],
      }),
    );
    expect(post?.text).toBe("Read https://docs.example.org/guide and watch");
    expect(post?.links).toEqual([
      {
        url: "https://docs.example.org/guide",
        display: "docs.example.org/guide",
        short: "https://t.co/link",
      },
    ]);
  });
});

describe("parser hardening", () => {
  test("converts X code-point indices with emoji before media and URL entities", () => {
    const beforeMedia = "🚀🔥 Check this out ";
    const raw = `${beforeMedia}https://t.co/media1234`;
    const mediaStart = Array.from(beforeMedia).length;
    const mediaEnd = Array.from(raw).length;
    const post = parseTweetResult(
      tweet({
        rest_id: "301",
        details: { full_text: raw, created_at_ms: 1_700_000_000_000 },
        media_entities2: [
          {
            type: "photo",
            id_str: "m-emoji",
            media_url_https: "https://pbs.twimg.com/media/ok.jpg",
            indices: [mediaStart, mediaEnd],
          },
        ],
      }),
    );
    expect(post?.text).toBe("🚀🔥 Check this out");

    const rawLink = "🚀 read https://t.co/link now";
    const linkStart = Array.from("🚀 read ").length;
    const linkEnd = linkStart + Array.from("https://t.co/link").length;
    const linked = parseTweetResult(
      tweet({
        rest_id: "302",
        details: { full_text: rawLink, created_at_ms: 1_700_000_000_000 },
        url_entities: [
          {
            url: "https://t.co/link",
            expanded_url: "https://example.com/story",
            display_url: "example.com/story",
            indices: [linkStart, linkEnd],
          },
        ],
      }),
    );
    expect(linked?.text).toBe("🚀 read https://example.com/story now");
    expect(linked?.links).toEqual([
      {
        url: "https://example.com/story",
        display: "example.com/story",
        short: "https://t.co/link",
      },
    ]);
  });

  test("decodes HTML entities once after applying entity positions", () => {
    const post = parseTweetResult(
      tweet({
        details: {
          full_text: "R&amp;D &lt;3 &quot;quotes&quot; &amp;lt; kept",
          created_at_ms: 1_700_000_000_000,
        },
      }),
    );
    expect(post?.text).toBe('R&D <3 "quotes" &lt; kept');
  });

  test("rejects non-http URL schemes in avatars, media and links", () => {
    const post = parseTweetResult(
      tweet({
        core: {
          user_results: {
            result: {
              rest_id: "u-bad",
              core: { name: "Bad", screen_name: "bad" },
              avatar: { image_url: "javascript:alert(1)" },
            },
          },
        },
        media_entities2: [
          {
            type: "photo",
            id_str: "bad-media",
            media_url_https: "data:image/svg+xml,<svg/>",
          },
          {
            type: "video",
            id_str: "ok-video",
            media_url_https: "https://pbs.twimg.com/poster.jpg",
            video_info: {
              variants: [
                { content_type: "video/mp4", bitrate: 1, url: "javascript:alert(2)" },
                { content_type: "video/mp4", bitrate: 2, url: "https://video.twimg.com/ok.mp4" },
              ],
            },
          },
        ],
        url_entities: [
          {
            url: "https://t.co/bad",
            expanded_url: "javascript:alert(1)",
            display_url: "bad",
          },
          {
            url: "https://t.co/good",
            expanded_url: "https://example.com/good",
            display_url: "example.com/good",
          },
        ],
      }),
    );
    expect(post?.author.avatarUrl).toBeNull();
    expect(post?.media.map((item) => item.id)).toEqual(["ok-video"]);
    expect(post?.media[0].videoUrl).toBe("https://video.twimg.com/ok.mp4");
    expect(post?.links.map((link) => link.url)).toEqual(["https://example.com/good"]);
  });

  test("falls back to snowflake time when created_at_ms is out of Date range", () => {
    const post = parseTweetResult(
      tweet({ rest_id: "100", details: { full_text: "Still valid", created_at_ms: 1e16 } }),
    );
    expect(post?.createdAt).toBe(1_288_834_974_657);
  });

  test("supports legacy quote-tweets, top-level verification and null timelines", () => {
    const quoted = tweet({ rest_id: "401", details: { full_text: "Legacy quote" } });
    const post = parseTweetResult(
      tweet({
        rest_id: "400",
        details: { full_text: "", created_at_ms: 1_700_000_000_000 },
        quoted_status_result: { result: quoted },
      }),
    );
    expect(post?.quoted?.text).toBe("Legacy quote");
    expect(post?.quoted?.id).toBe("401");

    const verified = parseTweetResult(
      tweet({
        core: {
          user_results: {
            result: {
              rest_id: "u-old",
              is_blue_verified: true,
              legacy: {
                name: "Old User",
                screen_name: "olduser",
              },
            },
          },
        },
      }),
    );
    expect(verified?.author.verified).toBe(true);
    expect(timelineSource({ data: { bookmark_timeline_v2: null } })).toBeNull();
    expect(timelineSource({ data: { whatever: true } })).toBeNull();
  });

  test("reports unrecognized timelines and counts tombstones as entries", () => {
    const unknown = parseTimelinePayload({ data: { something: { instructions: "nope" } } });
    expect(unknown).toEqual({
      tweets: [],
      cursor: null,
      recognized: false,
      hasEntries: false,
      unparsedTweetIds: [],
      unparsedEntries: 0,
    });

    const tomb = parseTimelinePayload(
      pageWith([
        {
          entry_id: "tomb",
          content: {
            __typename: "TimelineTimelineItem",
            itemContent: { tweet_results: { result: { __typename: "TweetTombstone" } } },
          },
        },
        {
          entry_id: "cursor",
          content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value: "c2" },
        },
      ]),
    );
    expect(tomb).toMatchObject({ tweets: [], cursor: "c2", recognized: true, hasEntries: true });
  });
});

describe("unparsed entries and quote-only posts", () => {
  test("reports unparseable tweet entries without counting tombstones", () => {
    const payload = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                __typename: "TimelineAddEntries",
                entries: [
                  {
                    entry_id: "tweet-777",
                    content: {
                      __typename: "TimelineTimelineItem",
                      itemContent: {
                        __typename: "TimelineTweet",
                        tweet_results: {
                          result: { __typename: "Tweet", rest_id: "777", futureSchema: true },
                        },
                      },
                    },
                  },
                  {
                    entry_id: "tweet-anon",
                    content: {
                      __typename: "TimelineTimelineItem",
                      itemContent: { __typename: "TimelineTweet" },
                    },
                  },
                  {
                    entry_id: "tweet-778",
                    content: {
                      __typename: "TimelineTimelineItem",
                      itemContent: {
                        tweet_results: { result: { __typename: "TweetTombstone", rest_id: "778" } },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    };
    const page = parseTimelinePayload(payload);
    expect(page.tweets).toEqual([]);
    expect(page.recognized).toBe(true);
    expect(page.hasEntries).toBe(true);
    expect(page.unparsedTweetIds).toEqual(["777"]);
    expect(page.unparsedEntries).toBe(1);
  });

  test("keeps a quote-only post whose quoted post became a tombstone", () => {
    const post = parseTweetResult(
      tweet({
        rest_id: "500",
        details: { full_text: "", created_at_ms: 1_700_000_000_000 },
        quoted_tweet_results: { result: { __typename: "TweetTombstone" } },
      }),
    );
    expect(post).not.toBeNull();
    expect(post?.id).toBe("500");
    expect(post?.text).toBe("");
    expect(post?.quoted).toBeNull();
  });
});
