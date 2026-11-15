import assert from "node:assert/strict";
export const browserXHTTPExtra = {
  headers: {
    Authorization: "Bearer synthetic-browser-extra",
    "X-Preview": "<img src=x onerror=alert(1)>",
  },
  sessionPlacement: "header",
  sessionKey: "X-Pals-Session",
  uplinkDataPlacement: "header",
  uplinkDataKey: "X-Pals-Data",
  uplinkChunkSize: 512,
  xPaddingBytes: "200-300",
  noSSEHeader: true,
  scMaxBufferedPosts: 30,
};
export const browserXHTTPOptions = {
  headers: browserXHTTPExtra.headers,
  "session-placement": "header",
  "session-key": "X-Pals-Session",
  "uplink-data-placement": "header",
  "uplink-data-key": "X-Pals-Data",
  "uplink-chunk-size": "512",
  "x-padding-bytes": "200-300",
};
export async function openXHTTPExtra(scope: any, en: boolean) {
  const button = scope.getByRole("button", {
    name: en ? /^XHTTP advanced parameters/ : /^XHTTP 高级参数/,
  });
  if ((await button.getAttribute("aria-expanded")) !== "true")
    await button.click();
}
export async function importXHTTPExtra(scope: any, en: boolean) {
  await openXHTTPExtra(scope, en);
  const input = scope.getByLabel(en ? "Import extra JSON" : "导入 extra JSON", {
    exact: true,
  });
  await input.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"unknown":true}'),
  });
  await scope
    .getByRole("alert")
    .filter({ hasText: en ? "valid extra JSON" : "合法 extra JSON" })
    .waitFor();
  await input.setInputFiles({
    name: "extra.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(browserXHTTPExtra)),
  });
  const preview = scope.getByLabel(
    en ? "Imported extra JSON preview" : "已导入 extra JSON 预览",
    { exact: true },
  );
  await preview.waitFor();
  await preview
    .getByText('"<img src=x onerror=alert(1)>"', { exact: true })
    .waitFor();
  assert.equal(
    await preview.locator("img,script,textarea,[contenteditable=true]").count(),
    0,
  );
  await preview.scrollIntoViewIfNeeded();
  assert.equal(
    await preview.evaluate((element: HTMLElement) => {
      const container =
        element.closest('[role="dialog"]') ?? document.querySelector("main");
      return !!container && container.scrollWidth <= container.clientWidth + 1;
    }),
    true,
    "code preview must scroll internally without widening the form",
  );
}
export async function storedXHTTPExtra(scope: any, en: boolean) {
  await openXHTTPExtra(scope, en);
  await scope
    .getByRole("status")
    .filter({
      hasText: en ? "retained during ordinary edits" : "普通编辑会保留",
    })
    .waitFor();
  assert(!(await scope.innerText()).includes("synthetic-browser-extra"));
  assert.equal(
    await scope
      .getByLabel(
        en ? "Imported extra JSON preview" : "已导入 extra JSON 预览",
        { exact: true },
      )
      .count(),
    0,
  );
}
