const address = document.querySelector('#address');
const key = document.querySelector('#key');
const save = document.querySelector('#save');
const message = document.querySelector('#message');

window.scoutSettings.read().then((settings) => {
  address.value = settings.address;
  if (settings.hasKey) key.placeholder = 'Giữ nguyên khóa đang lưu';
  save.disabled = false;
}).catch(() => { message.textContent = 'Không đọc được cài đặt.'; });

document.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  save.disabled = true;
  message.textContent = 'Đang lưu…';
  try {
    await window.scoutSettings.save(address.value, key.value);
  } catch (err) {
    message.textContent = err.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
    save.disabled = false;
  }
});
