const LOG_PREFIX = '[OpenSearch JSON Parser]';

function debug(...args) {
    console.log(LOG_PREFIX, ...args);
}

let config = { fields: [] };

debug('Content script loaded');

// Load config initially
chrome.storage.sync.get(['fields'], (data) => {
    debug('Loaded config from storage:', data);
    if (data.fields) config.fields = data.fields;
    init();
});

// Listen for config changes
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'sync') {
        debug('Config changed:', changes);
        if (changes.fields) config.fields = changes.fields.newValue;
        init();
    }
});

function init() {
    if (config.fields.length === 0) {
        debug('No fields configured to parse. Extension inactive.');
        return;
    }

    debug('Fields configured. Starting observer...');
    startObserver();
    processDOM(); // Initial run
}

let observer = null;
function startObserver() {
    if (observer) observer.disconnect();
    
    let timeout = null;
    observer = new MutationObserver((mutations) => {
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => {
            processDOM();
        }, 500); // Debounce for performance
    });
    
    // Watch for attribute changes (specifically 'class' to detect expand/collapse)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    debug('Observer started on document.body');
}

function processDOM() {
    let processedCount = 0;

    config.fields.forEach(fieldName => {
        // Find rows specifically matching the OpenSearch data-test-subj pattern
        const rowSelector = `tr[data-test-subj="tableDocViewRow-${fieldName}"]`;
        const rows = document.querySelectorAll(rowSelector);

        rows.forEach(row => {
            if (row.dataset.osJsonParsed) return; // Already processed

            // Find the specific value div within this row
            const valueSelector = `div[data-test-subj="tableDocViewRow-${fieldName}-value"]`;
            const valueDiv = row.querySelector(valueSelector);

            if (valueDiv) {
                // If the value div is collapsed (has truncate-by-height), we skip parsing it.
                // It will remain completely untouched.
                if (valueDiv.classList.contains('truncate-by-height')) {
                    return; 
                }

                debug(`Found matching expanded field: "${fieldName}"`);
                
                // Get the text content, removing any leading/trailing whitespace
                const textContent = valueDiv.textContent.trim();
                
                if (!textContent || textContent === '-') {
                    debug(`Value for "${fieldName}" is empty or '-'`);
                    return;
                }

                try {
                    const parsed = JSON.parse(textContent);
                    debug(`Successfully parsed JSON for field "${fieldName}"`, parsed);
                    
                    row.dataset.osJsonParsed = "true";
                    
                    // Add class to the parent container to help manage original content visibility
                    valueDiv.classList.add('json-parsed-cell');

                    const container = createMainContainer(parsed, textContent);
                    valueDiv.replaceChildren(container);
                    processedCount++;

                } catch (e) {
                    debug(`Failed to parse JSON for field "${fieldName}". Text was:`, textContent.substring(0, 50) + '...', e);
                }
            }
        });
    });

    if (processedCount > 0) {
        debug(`Processed ${processedCount} new JSON fields in this DOM pass.`);
    }
}

function createMainContainer(parsedJson, originalText) {
    const container = document.createElement('div');
    container.className = 'os-json-parser-container';
    
    const header = document.createElement('div');
    header.className = 'os-json-parser-header';
    
    const title = document.createElement('strong');
    title.textContent = 'Parsed JSON';
    
    const toggleOriginalBtn = document.createElement('button');
    toggleOriginalBtn.className = 'os-json-toggle-btn';
    toggleOriginalBtn.textContent = 'Show Original Text';
    
    header.appendChild(title);
    header.appendChild(toggleOriginalBtn);
    container.appendChild(header);

    const treeRoot = buildTree('root', parsedJson, true, true);
    container.appendChild(treeRoot);

    const originalContainer = document.createElement('div');
    originalContainer.style.display = 'none';
    originalContainer.className = 'os-json-original-text';
    originalContainer.textContent = originalText;
    container.appendChild(originalContainer);

    toggleOriginalBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isHidden = originalContainer.style.display === 'none';
        originalContainer.style.display = isHidden ? 'block' : 'none';
        treeRoot.style.display = isHidden ? 'none' : 'block';
        toggleOriginalBtn.textContent = isHidden ? 'Show Parsed JSON' : 'Show Original Text';
    });

    container.addEventListener('click', (e) => {
        e.stopPropagation(); // Prevent OpenSearch row expansion from triggering
    });

    return container;
}

function buildTree(key, value, isLast, isRoot = false) {
    const container = document.createElement('div');
    container.className = 'os-json-node';

    if (value !== null && typeof value === 'object') {
        const isArray = Array.isArray(value);
        const details = document.createElement('details');
        details.open = true;
        
        const summary = document.createElement('summary');
        const keyMarkup = isRoot ? '' : `<span class="os-json-key">"${escapeHtml(key)}"</span>: `;
        summary.innerHTML = `${keyMarkup}<span class="os-json-brace">${isArray ? '[' : '{'}</span>`;
        details.appendChild(summary);

        const childrenContainer = document.createElement('div');
        childrenContainer.className = 'os-json-children';

        const keys = Object.keys(value);
        keys.forEach((k, index) => {
            childrenContainer.appendChild(buildTree(k, value[k], index === keys.length - 1, false));
        });

        details.appendChild(childrenContainer);

        const closing = document.createElement('div');
        closing.className = 'os-json-brace';
        closing.textContent = (isArray ? ']' : '}') + (isRoot || isLast ? '' : ',');
        details.appendChild(closing);

        container.appendChild(details);
    } else {
        const type = value === null ? 'null' : typeof value;
        let displayValue = String(value);
        if (type === 'string') {
            displayValue = `"${escapeHtml(value)}"`;
        } else if (type === 'null') {
            displayValue = 'null';
        }
        
        const keyMarkup = isRoot ? '' : `<span class="os-json-key">"${escapeHtml(key)}"</span>: `;
        container.innerHTML = `${keyMarkup}<span class="os-json-${type}">${displayValue}</span><span class="os-json-brace">${isRoot || isLast ? '' : ','}</span>`;
    }
    
    return container;
}

function escapeHtml(unsafe) {
    return String(unsafe)
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;");
}