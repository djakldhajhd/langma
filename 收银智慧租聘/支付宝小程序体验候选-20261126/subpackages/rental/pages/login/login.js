const auth = require('../../../../utils/auth');

Page({
  data: { user: null, loading: false, redirect: '' },
  // 从路由读取登录后返回位置并初始化登录页。
  onLoad(query) {
    this.setData({ redirect: query.redirect ? decodeURIComponent(query.redirect) : '' });
  },
  // 页面显示时刷新需要恢复或重新读取的状态。
  onShow() {
    this.setData({ user: auth.currentUser() });
  },
  // 启动登录并根据验证结果更新会话。
  async login() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const user = await auth.authorize();
      this.setData({ user });
      my.showToast({ content: '登录成功' });
      this.goBack();
    } catch (e) {
      my.alert({ title: e.message || '登录失败' });
    } finally {
      this.setData({ loading: false });
    }
  },
  // 清除当前账号会话。
  logout() {
    auth.logout();
    this.setData({ user: null });
    my.showToast({ content: '已退出登录' });
  },
  // 记录图片加载失败，便于定位错误资源。
  imageError(e) { console.error('[image load failed]', e.currentTarget.dataset.src, e.detail || {}); },
  // 按当前导航来源返回上一层页面。
  goBack() {
    auth.returnFromLogin(this.data.redirect);
  }
});
