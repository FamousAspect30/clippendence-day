(() => {
  // ONLYOFFICE starts one background instance per editor. Each panel owns
  // its own selection and socket, even if two open files have the same name.
  const { plugin } = window.Asc;
  let panel;
  plugin.init = () => {
    if (panel) return;
    // The host injects PluginWindow after loading this script, before init.
    panel = new window.Asc.PluginWindow();
    panel.show({
      url: "index.html", description: "Clippendence Day",
      type: "panelRight", isVisual: true, isActivated: false, isCanDocked: false,
      isViewer: true, isDisplayedInViewer: true,
      EditorsSupport: ["word", "cell", "slide", "pdf"],
      icons: ["resources/light/icon.png", "resources/light/icon@2x.png"], buttons: []
    });
  };
  plugin.button = (id, windowId) => {
    if (windowId) return;
    panel?.close();
    panel = null;
    plugin.executeCommand("close", "");
  };
})();
