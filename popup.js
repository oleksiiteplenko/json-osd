document.addEventListener('DOMContentLoaded', () => {
    chrome.storage.sync.get(['fields'], (data) => {
        if (data.fields) document.getElementById('fields').value = data.fields.join('\n');
    });
});

document.getElementById('save').addEventListener('click', () => {
    const fields = document.getElementById('fields').value.split('\n').map(s => s.trim()).filter(Boolean);

    chrome.storage.sync.set({ fields }, () => {
        const status = document.getElementById('status');
        status.textContent = 'Settings saved!';
        setTimeout(() => { status.textContent = ''; }, 2000);
    });
});