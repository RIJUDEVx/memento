import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Memento — keep your X Bookmarks",
    short_name: "Memento",
    description:
      "A private, local archive of your X Bookmarks. Posts stay readable after they are removed, with categories and filters.",
    version: "0.1.0",
    permissions: ["storage", "nativeMessaging"],
    host_permissions: ["https://x.com/*", "https://twitter.com/*"],
    icons: {
      16: "/icon/16.png",
      32: "/icon/32.png",
      48: "/icon/48.png",
      128: "/icon/128.png",
    },
    action: {
      default_title: "Open Memento — X Bookmarks",
      default_icon: "/icon/48.png",
    },
  },
});
