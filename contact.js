// Encoding keeps addresses out of the initial markup. Static site visitors can still decode them.
const contacts = {
  primary: 'Y2hhbHkyN0BxcS5jb20=',
  gmail: 'Y2hhbHkyN3loeUBnbWFpbC5jb20=',
  qq: 'MTYyMzMyMzQ1Mg=='
};
const contactList = document.querySelector('.contact-list');
const copyStatus = document.getElementById('contact-status');
let statusTimer;
let contactAction = 0;

function clearCopyStatus() {
  clearTimeout(statusTimer);
  copyStatus.textContent = '';
  // Ignore a pending clipboard response if the visitor has since hidden a value.
  return ++contactAction;
}

function showCopyStatus(message, duration) {
  copyStatus.textContent = message;
  statusTimer = setTimeout(() => { copyStatus.textContent = ''; }, duration);
}

// A cached page from before the reveal controls used plain contact rows.
if (contactList.querySelector('#copy-qq')) {
  const keys = ['primary', 'gmail', 'qq'];
  contactList.querySelectorAll('dd').forEach((row, index) => {
    if (!keys[index]) return;
    row.replaceChildren();
    row.dataset.contact = keys[index];
  });
}

for (const row of contactList.querySelectorAll('dd[data-contact]')) {
  const key = row.dataset.contact;
  if (!Object.hasOwn(contacts, key)) continue;
  const label = row.previousElementSibling.textContent;
  const toggle = document.createElement('button');
  const copy = document.createElement('button');
  const value = document.createElement('span');
  value.className = 'contact-value';
  value.id = 'contact-' + key;
  toggle.type = copy.type = 'button';
  toggle.className = 'contact-toggle';
  toggle.setAttribute('aria-controls', value.id);
  copy.className = 'contact-copy';
  copy.textContent = '复制';
  copy.setAttribute('aria-label', '复制' + label);
  row.append(toggle, copy, value);

  function setContactVisible(visible) {
    value.hidden = !visible;
    toggle.textContent = visible ? '收起' : '查看';
    toggle.setAttribute('aria-label', toggle.textContent + label);
    toggle.setAttribute('aria-expanded', String(visible));
    value.replaceChildren();
    if (!visible) return;
    const item = document.createElement(key === 'qq' ? 'span' : 'a');
    item.textContent = atob(contacts[key]);
    if (key === 'qq') item.tabIndex = -1;
    else item.href = 'mailto:' + item.textContent;
    value.append(item);
  }

  toggle.addEventListener('click', () => {
    clearCopyStatus();
    setContactVisible(value.hidden);
  });

  copy.addEventListener('click', async () => {
    const action = clearCopyStatus();
    try {
      await navigator.clipboard.writeText(atob(contacts[key]));
      if (action === contactAction) showCopyStatus('已复制' + label, 3000);
    } catch {
      if (action !== contactAction) return;
      if (value.hidden) setContactVisible(true);
      const item = value.firstElementChild;
      item.focus();
      const range = document.createRange();
      range.selectNodeContents(item);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      showCopyStatus('已选中' + label + '，可以手动复制', 6000);
    }
  });

  setContactVisible(false);
  window.addEventListener('pagehide', () => setContactVisible(false));
}
window.addEventListener('pagehide', clearCopyStatus);
contactList.hidden = false;
