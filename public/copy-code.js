// The page behind "Copy code" in VOIDAJ's emails. The code is in the part of
// the address after the #, which is never sent to the server. Only six digits
// are accepted, so a link can't put other words on this page.
(function () {
  var code = decodeSafe(location.hash.slice(1))
  var box = document.getElementById('code')
  var button = document.getElementById('copy')
  var note = document.getElementById('note')
  if (!/^\d{6}$/.test(code)) return
  // Take the code out of the address bar and the browser's history.
  history.replaceState(null, '', location.pathname)
  box.textContent = code
  box.hidden = false
  button.hidden = false
  note.textContent = 'Tap the button, then paste the code in VOIDAJ.'
  button.addEventListener('click', function () {
    copy().then(function () {
      button.textContent = 'Copied'
      note.textContent = 'Now go back to VOIDAJ and paste it.'
    }, function () {
      note.textContent = 'Your browser didn’t allow that. Press and hold the code to copy it.'
    })
  })
  function copy() {
    return navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject(new Error('no clipboard'))
  }
  function decodeSafe(s) { try { return decodeURIComponent(s) } catch (e) { return '' } }
})()
