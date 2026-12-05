const copyQQ = document.getElementById('copy-qq');
const qqNumber = document.getElementById('contact-qq');
const copyStatus = document.getElementById('contact-status');
let statusTimer;

function showCopyStatus(message, duration) {
  clearTimeout(statusTimer);
  copyStatus.textContent = message;
  statusTimer = setTimeout(() => { copyStatus.textContent = ''; }, duration);
}

copyQQ.hidden = false;
copyQQ.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(qqNumber.textContent.trim());
    showCopyStatus('已复制 QQ 号', 3000);
  } catch {
    qqNumber.focus();
    const range = document.createRange();
    range.selectNodeContents(qqNumber);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    showCopyStatus('已选中 QQ 号，可以手动复制', 6000);
  }
});
