let runtime;
try { runtime = require('./config/runtime'); } catch (_) {
  throw new Error('缺少有效的 ALIPAY_CLOUD_ENV 运行配置，请先执行 node scripts/set-runtime-config.cjs');
}
const cloudEnv = runtime && runtime.cloudEnv;
if (!/^env-[a-z0-9][a-z0-9-]{2,62}$/.test(cloudEnv || '')) {
  throw new Error('缺少有效的 ALIPAY_CLOUD_ENV 运行配置，请先执行 node scripts/set-runtime-config.cjs');
}

// 按当前运行配置创建或取得支付宝云开发客户端。
function createCloudClient() {
  if (typeof my === 'undefined' || !my.cloud) return null;
  if (typeof my.cloud.createCloudContext === 'function') {
    return my.cloud.createCloudContext({ env: cloudEnv });
  }
  return typeof my.cloud.callFunction === 'function' ? my.cloud : null;
}

App({
  // 小程序启动时尝试初始化云开发客户端。
  onLaunch() {
    this.getCloudReady().catch(() => {});
  },
  // 取得当前缓存的云客户端，尚未创建时按环境配置初始化。
  getCloud() {
    if (!this.globalData.cloud || typeof this.globalData.cloud.callFunction !== 'function') {
      this.globalData.cloud = createCloudClient();
    }
    return this.globalData.cloud;
  },
  // 等待客户端初始化完成并允许失败后重试。
  getCloudReady() {
    const client = this.getCloud();
    if (!client) return Promise.reject(new Error('尚未初始化支付宝云开发'));
    if (client.__ready) return Promise.resolve(client);
    if (client.__initPromise) return client.__initPromise;
    if (typeof client.init !== 'function') {
      client.__ready = true;
      return Promise.resolve(client);
    }
    const initPromise = new Promise((resolve, reject) => {
      let settled = false;
      // 确认初始化成功并只结算一次等待中的请求。
      const ok = () => {
        if (settled) return;
        settled = true;
        client.__ready = true;
        resolve(client);
      };
      // 结束本次初始化并将失败交给请求方。
      const fail = err => {
        if (settled) return;
        settled = true;
        reject(err || new Error('云开发初始化失败'));
      };
      const result = client.init({ success: ok, fail });
      if (result && typeof result.then === 'function') result.then(ok).catch(fail);
    });
    client.__initPromise = initPromise;
    initPromise.catch(() => {
      if (client.__initPromise === initPromise) client.__initPromise = null;
    });
    return initPromise;
  },
  globalData: { cloud: null, cloudEnv }
});
