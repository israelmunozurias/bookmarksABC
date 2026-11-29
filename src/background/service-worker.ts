chrome.action.onClicked.addListener(() => {
  const dashboardUrl = chrome.runtime.getURL('index.html');
  void chrome.tabs.create({ url: dashboardUrl });
});
