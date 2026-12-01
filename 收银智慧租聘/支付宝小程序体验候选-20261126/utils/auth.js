const KEY = 'cashier_rental_user_v1';

// 将支付宝授权信息整理为小程序会话字段。
function normalize(session) {
  if (!session || typeof session !== 'object') return null;
  const userInfo = session.userInfo || {};
  return {
    authCode: session.authCode || '',
    nickName: userInfo.nickName || userInfo.nick || userInfo.name || '已授权用户',
    avatar: userInfo.avatar || userInfo.avatarUrl || ''
  };
}

// 从本地缓存读取当前顾客会话。
function currentUser() {
  const result = my.getStorageSync({ key: KEY });
  return normalize(result.data);
}

// 判断当前是否有可用的顾客登录会话。
function isLoggedIn() {
  const user = currentUser();
  return !!(user && user.authCode);
}

// 规范化授权结果并保存当前顾客会话。
function saveSession(session) {
  my.setStorageSync({ key: KEY, data: session });
}

// 清除当前账号会话。
function logout() {
  my.removeStorageSync({ key: KEY });
}

// 从支付宝接口结果解出顾客资料。
function parseOpenUserInfo(response) {
  if (!response) return {};
  if (response.userInfo) return response.userInfo;
  if (response.response) {
    try {
      const parsed = JSON.parse(response.response);
      return parsed.response || parsed.userInfo || parsed;
    } catch (e) {
      return {};
    }
  }
  return response;
}

// 调用支付宝用户资料接口并处理授权结果。
function getUserInfo() {
  return new Promise(resolve => {
    if (typeof my.getAuthUserInfo === 'function') {
      my.getAuthUserInfo({ success: res => resolve(parseOpenUserInfo(res)), fail: () => resolve({}) });
    } else if (typeof my.getOpenUserInfo === 'function') {
      my.getOpenUserInfo({ success: res => resolve(parseOpenUserInfo(res)), fail: () => resolve({}) });
    } else {
      resolve({});
    }
  });
}

// 发起支付宝授权并按结果建立本地会话。
function authorize() {
  return new Promise((resolve, reject) => {
    my.getAuthCode({
      scopes: 'auth_user',
      success: async res => {
        const authCode = res.authCode || res.authcode || '';
        if (!authCode) {
          reject(new Error('未获取到授权码'));
          return;
        }
        const userInfo = await getUserInfo();
        const session = { authCode, userInfo, loginAt: Date.now() };
        saveSession(session);
        resolve(normalize(session));
      },
      fail: () => reject(new Error('授权失败，请重试'))
    });
  });
}

// 在顾客访问需登录页面前检查会话并保存返回位置。
function ensureLogin(redirect) {
  if (isLoggedIn()) return true;
  const target = redirect ? '?redirect=' + encodeURIComponent(redirect) : '';
  my.navigateTo({ url: '/subpackages/rental/pages/login/login' + target });
  return false;
}

// 登录成功后返回原页面或首页。
function returnFromLogin(fallback) {
  return new Promise(resolve => {
    // 返回小程序首页。
    const goHome = () => my.reLaunch({ url: '/pages/index/index', success: () => resolve(true), fail: () => resolve(false) });
    // 在授权资料读取失败时使用实际获得的凭据继续处理。
    const useFallback = () => {
      if (!fallback) {
        goHome();
        return;
      }
      my.redirectTo({ url: fallback, success: () => resolve(true), fail: goHome });
    };
    my.navigateBack({ delta: 1, success: () => resolve(true), fail: useFallback });
  });
}

module.exports = { currentUser, isLoggedIn, saveSession, logout, authorize, ensureLogin, returnFromLogin };
