const { loadPagesFromUniversalToken, subscribeAllPages } = require('./pageLoader');

async function run() {
  const targetPageId = process.argv[2];
  await loadPagesFromUniversalToken();
  await subscribeAllPages(targetPageId);
}

run();
