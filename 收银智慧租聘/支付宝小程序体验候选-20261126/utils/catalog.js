// 筛出商品允许选择且具有有效定价的期数。
function availablePeriods(goods) {
  return [1, 3, 6, 12].filter(period =>
    (!Array.isArray(goods.periods) || goods.periods.includes(period)) &&
    (!goods.periodPrices || Number.isSafeInteger(goods.periodPrices[period]) && goods.periodPrices[period] > 0));
}
module.exports = { availablePeriods };
