import { describe, expect, test } from "bun:test";

import {
  extractGraphqlPayloads,
  extractQueries,
  inlineScriptsFromHtml,
  inspectTsrScripts,
  parseTsrStream,
} from "@/lib/tsr";

describe("X TSR streams", () => {
  test("extracts query descriptors from a seroval router without running it", () => {
    const script = `(self.$R=self.$R||{})["tsr"]=[];$_TSR.router=($R=>$R[0]={manifest:void 0,matches:[{l:{bookmarksQuery:$R[2]={id:"abc123",name:"BookmarkTimeline",variables:$R[3]={count:20,cursor:null,featureOn:!0,featureOff:!1}}}}]})($R["tsr"]);`;
    const router = parseTsrStream([script]);
    const queries = extractQueries(router);
    expect(queries).toEqual({
      bookmarks: {
        id: "abc123",
        name: "BookmarkTimeline",
        variables: { count: 20, cursor: null, featureOn: true, featureOff: false },
      },
    });
  });

  test("extracts likesQuery as well", () => {
    const script = `($_TSR.router=($R=>$R[0]={matches:[{likesQuery:{id:"likesId",name:"likesQuery",variables:{userId:"42",count:20,cursor:null}}}]})($R["tsr"]));`;
    const queries = extractQueries(parseTsrStream([script]));
    expect(queries.likes).toEqual({
      id: "likesId",
      name: "likesQuery",
      variables: { userId: "42", count: 20, cursor: null },
    });
  });

  test("extracts serialized GraphQL payload strings from inline scripts", () => {
    const payload = { data: { bookmark_timeline_v2: { timeline: { instructions: [] } } } };
    const literal = JSON.stringify(JSON.stringify(payload));
    const script = `($R=>$R[30].next($R[31]={kind:1,key:"abc",result:$R[32]={kind:0,value:${literal}}}))($R["tsr"]);`;
    const payloads = extractGraphqlPayloads([script, 'const note = "value:\\"{not json}\\"";']);
    expect(payloads).toEqual([payload]);
  });

  test("ignores non-GraphQL strings and malformed JSON", () => {
    const payloads = extractGraphqlPayloads([
      'value:"not json"',
      'value:"{\\"data\\": broken}"',
      'value:"{\\"hello\\": 1}"',
    ]);
    expect(payloads).toEqual([]);
  });

  test("reads inline scripts from fetched HTML and skips external scripts", () => {
    const html = `<html><head><script src="/app.js"></script></head><body><script>window.a = 1;</script><script type="module">window.b = "x";</script></body></html>`;
    expect(inlineScriptsFromHtml(html)).toEqual(["window.a = 1;", 'window.b = "x";']);
  });

  test("inspects combined scripts for queries and payloads", () => {
    const payload = { data: { likes: { timeline: { instructions: [] } } } };
    const router = `$_TSR.router=($R=>$R[0]={likesQuery:{id:"likes1",name:"likesQuery",variables:{userId:"7",count:20}}})($R["tsr"]);`;
    const value = `value:${JSON.stringify(JSON.stringify(payload))}`;
    const inspection = inspectTsrScripts([
      router,
      `($R=>$R[1].next($R[2]={result:${value}}))($R["tsr"]);`,
    ]);
    expect(inspection.queries.likes?.id).toBe("likes1");
    expect(inspection.payloads).toEqual([payload]);
  });
});

describe("reader hardening", () => {
  test("decodes escaped single quotes inside double-quoted JS strings", () => {
    const payload = { data: { bookmark_timeline_v2: { note: "It's fine" } } };
    const literal = JSON.stringify(JSON.stringify(payload)).replace("It's", "It\\'s");
    expect(extractGraphqlPayloads([`value:${literal}`])).toEqual([payload]);
  });

  test("does not throw on an out-of-range unicode escape", () => {
    const script = 'value:"{\\"data\\":{\\"x\\":\\"\\u{110000}\\"}}"';
    const payloads = extractGraphqlPayloads([script]);
    expect(payloads.length).toBe(1);
  });

  test("$R=> inside string data never poisons the router or descriptors", () => {
    const router = `$_TSR.router=($R=>$R[0]={matches:[{bookmarksQuery:{id:"goodId",name:"BookmarkTimeline",variables:{}}}]})($R["tsr"]);`;
    const poisoned = `const note = "$R=>$R[0]={matches:[{bookmarksQuery:{id:\\"POISONED\\",name:\\"BookmarkTimeline\\"}}]}";`;
    const routerWithText = `$_TSR.router=($R=>$R[0]={matches:[{bookmarksQuery:{id:"goodId",name:"BookmarkTimeline",variables:{}}, tweet:"$R=>$R[0]={id:'POISONED'}"}]})($R["tsr"]);`;
    for (const scripts of [[router, poisoned], [routerWithText], [poisoned, router]]) {
      const queries = extractQueries(parseTsrStream(scripts));
      expect(queries.bookmarks?.id).toBe("goodId");
    }
  });
});

test("reader tolerates invalid unicode escapes in a router script", () => {
  const router = `$_TSR.router=($R=>$R[0]={matches:[{bookmarksQuery:{id:"goodId",name:"BookmarkTimeline",variables:{note:"\\u{110000} and \\u{zz} and \\u{12"}}}]})($R["tsr"]);`;
  expect(() => inspectTsrScripts([router])).not.toThrow();
  const inspection = inspectTsrScripts([router]);
  expect(inspection.queries.bookmarks?.id).toBe("goodId");
  expect(String(inspection.queries.bookmarks?.variables.note)).toContain("\uFFFD");
});

test("reads reference bodies split across scripts from the router assignment", () => {
  const body = `($R=>$R[0]={matches:[{bookmarksQuery:{id:"splitId",name:"BookmarkTimeline",variables:{count:20}}}]})($R["tsr"]);`;
  const marker = "$_TSR.router=$R[0];";
  const inspection = inspectTsrScripts([body, marker]);
  expect(inspection.queries.bookmarks?.id).toBe("splitId");
  const reversed = inspectTsrScripts([marker, body]);
  expect(reversed.queries.bookmarks?.id).toBe("splitId");
});
