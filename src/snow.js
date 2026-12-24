// Snow behind the pages at Christmas (David, Dec 24). From 1 December to
// 21 January the drawn shapes give way to falling snow; on 22 January the
// shapes come back by themselves. Months count from 0. To stop it, make
// isSnowSeason return false.
export function isSnowSeason(d = new Date()) {
  const m = d.getMonth()
  return m === 11 || (m === 0 && d.getDate() <= 21)
}
