const state = {
    images: [],
    currentIndex: -1,
    transform: { x: 0, y: 0, scale: 1 },
    isDragging: false,
    lastMouse: { x: 0, y: 0 },
    cropSize: { width: 512, height: 512 }
};

// DOM Elements
const els = {
    targetWidth: document.getElementById('target-width'),
    targetHeight: document.getElementById('target-height'),
    btnSelectRoot: document.getElementById('btn-select-root'),
    btnAddOutput: document.getElementById('btn-add-output'),
    fileList: document.getElementById('file-list'),
    fileCount: document.getElementById('file-count'),
    workspace: document.getElementById('workspace'),
    imageLayer: document.getElementById('image-layer'),
    currentImage: document.getElementById('current-image'),
    cropBox: document.getElementById('crop-box'),
    workspaceMessage: document.getElementById('workspace-message'),
    outputList: document.getElementById('output-list'),
    btnSkip: document.getElementById('btn-skip'),
    btnSave: document.getElementById('btn-save'),
    statusMsg: document.getElementById('status-msg'),
    tagOutput: document.getElementById('tag-output'),
    tagVisualList: document.getElementById('tag-visual-list'),
    btnWd14: document.getElementById('btn-wd14'),
    btnOtherApi: document.getElementById('btn-other-api')
};

// Init
function init() {
    updateCropBox();
    
    // Event Listeners
    els.btnSelectRoot.addEventListener('click', selectRoot);
    els.btnAddOutput.addEventListener('click', addOutput);
    els.btnSkip.addEventListener('click', () => nextImage());
    els.btnSave.addEventListener('click', saveImage);
    
    els.btnWd14.addEventListener('click', interrogateWd14);
    els.btnOtherApi.addEventListener('click', interrogateDoubao);
    
    els.targetWidth.addEventListener('change', updateCropBox);
    els.targetHeight.addEventListener('change', updateCropBox);
    
    els.tagOutput.addEventListener('input', renderTags);
    
    // Workspace Interaction
    els.workspace.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    els.workspace.addEventListener('wheel', onWheel);
    
    // Keyboard
    document.addEventListener('keydown', (e) => {
        if (e.code === 'Space') {
            e.preventDefault(); // Prevent scrolling
            saveImage();
        }
    });
}

// --- Core Logic ---

function updateCropBox() {
    const w = parseInt(els.targetWidth.value) || 512;
    const h = parseInt(els.targetHeight.value) || 512;
    state.cropSize = { width: w, height: h };
    
    els.cropBox.style.width = `${w}px`;
    els.cropBox.style.height = `${h}px`;
    
    // Center the crop box
    // We use CSS centering, but we set explicit size
    els.cropBox.style.left = '50%';
    els.cropBox.style.top = '50%';
    els.cropBox.style.transform = 'translate(-50%, -50%)';
}

async function selectRoot() {
    try {
        const res = await fetch('/api/select_root', { method: 'POST' });
        const data = await res.json();
        
        if (data.success) {
            state.images = data.images;
            els.fileCount.textContent = state.images.length;
            renderFileList();
            
            if (state.images.length > 0) {
                loadImage(0);
                els.workspaceMessage.style.display = 'none';
            } else {
                els.workspaceMessage.textContent = "No images found in selected directory";
                els.workspaceMessage.style.display = 'block';
            }
        }
    } catch (err) {
        console.error(err);
        alert("Error selecting root directory");
    }
}

async function addOutput() {
    try {
        const res = await fetch('/api/add_output_root', { method: 'POST' });
        const data = await res.json();
        
        if (data.success) {
            renderOutputGroup(data.root, data.leafs);
        }
    } catch (err) {
        console.error(err);
        alert("Error adding output directory");
    }
}

function renderOutputGroup(rootPath, leafs) {
    const groupDiv = document.createElement('div');
    groupDiv.className = 'output-group';
    
    const titleDiv = document.createElement('div');
    titleDiv.className = 'output-group-title';
    titleDiv.textContent = rootPath;
    groupDiv.appendChild(titleDiv);
    
    leafs.forEach(path => {
        const itemDiv = document.createElement('div');
        itemDiv.className = 'output-item';
        
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = path;
        checkbox.id = `out-${path.replace(/[^a-zA-Z0-9]/g, '_')}`; // Simple ID sanitization
        
        const label = document.createElement('label');
        label.htmlFor = checkbox.id;
        // Show relative path from root if possible, or just basename
        // For simplicity, let's show the folder name. 
        // If the leaf is the root itself, show "."
        let displayName = path;
        if (path.startsWith(rootPath)) {
            displayName = path.substring(rootPath.length);
            if (displayName.startsWith('\\') || displayName.startsWith('/')) {
                displayName = displayName.substring(1);
            }
        }
        if (!displayName) displayName = ".";
        
        label.textContent = displayName;
        
        itemDiv.appendChild(checkbox);
        itemDiv.appendChild(label);
        groupDiv.appendChild(itemDiv);
    });
    
    els.outputList.appendChild(groupDiv);
}

function renderFileList() {
    els.fileList.innerHTML = '';
    state.images.forEach((path, idx) => {
        const li = document.createElement('li');
        // Show only filename
        const parts = path.split(/[\\/]/);
        li.textContent = parts[parts.length - 1];
        li.dataset.index = idx;
        li.onclick = () => loadImage(idx);
        els.fileList.appendChild(li);
    });
}

function loadImage(index) {
    if (index < 0 || index >= state.images.length) return;
    
    state.currentIndex = index;
    
    // Highlight in list
    const items = els.fileList.querySelectorAll('li');
    items.forEach(li => li.classList.remove('active'));
    if (items[index]) items[index].classList.add('active');
    
    const path = state.images[index];
    // Use encodeURIComponent for path
    els.currentImage.src = `/api/get_image?path=${encodeURIComponent(path)}`;
    
    els.currentImage.onload = () => {
        resetImageTransform();
    };
}

function resetImageTransform() {
    const img = els.currentImage;
    const cw = state.cropSize.width;
    const ch = state.cropSize.height;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    
    // "Cover" logic: Scale so the image covers the crop box
    // Scale to match the smaller dimension of the crop box? 
    // No, to cover, we need to match the larger dimension relative to aspect ratio?
    // Actually, we want min(scale_w, scale_h) >= 1 ? No.
    // We want the image to be at least as big as the crop box.
    
    const scaleW = cw / iw;
    const scaleH = ch / ih;
    const scale = Math.max(scaleW, scaleH); // Max ensures coverage
    
    state.transform.scale = scale;
    
    // Center image
    // Workspace center
    const workspaceRect = els.workspace.getBoundingClientRect();
    const wx = workspaceRect.width / 2;
    const wy = workspaceRect.height / 2;
    
    // Image center at (0,0) of image layer, so we translate image layer to center
    // But image layer transform-origin is 0 0.
    // So we want (iw * scale) / 2 to be at wx.
    
    state.transform.x = wx - (iw * scale) / 2;
    state.transform.y = wy - (ih * scale) / 2;
    
    applyTransform();
}

function applyTransform() {
    els.imageLayer.style.transform = `translate(${state.transform.x}px, ${state.transform.y}px) scale(${state.transform.scale})`;
}

// --- Interaction ---

function onMouseDown(e) {
    if (e.button !== 0) return; // Left click only
    state.isDragging = true;
    state.lastMouse = { x: e.clientX, y: e.clientY };
    e.preventDefault();
}

function onMouseMove(e) {
    if (!state.isDragging) return;
    
    const dx = e.clientX - state.lastMouse.x;
    const dy = e.clientY - state.lastMouse.y;
    
    state.transform.x += dx;
    state.transform.y += dy;
    
    state.lastMouse = { x: e.clientX, y: e.clientY };
    applyTransform();
}

function onMouseUp() {
    state.isDragging = false;
}

function onWheel(e) {
    e.preventDefault();
    
    const zoomSpeed = 0.1;
    const direction = e.deltaY > 0 ? -1 : 1;
    const factor = 1 + (direction * zoomSpeed);
    
    const oldScale = state.transform.scale;
    let newScale = oldScale * factor;
    
    // Limit min scale? Maybe not strictly, but prevent 0 or negative
    if (newScale < 0.01) newScale = 0.01;
    
    // Zoom towards mouse
    const rect = els.workspace.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    
    // Calculate point in image (relative to image origin, unscaled)
    // current_screen_x = transform.x + image_x * oldScale
    // image_x = (current_screen_x - transform.x) / oldScale
    
    const ix = (mx - state.transform.x) / oldScale;
    const iy = (my - state.transform.y) / oldScale;
    
    // New transform.x
    // mx = new_transform.x + ix * newScale
    // new_transform.x = mx - ix * newScale
    
    state.transform.x = mx - ix * newScale;
    state.transform.y = my - iy * newScale;
    state.transform.scale = newScale;
    
    applyTransform();
}

// --- Tagger ---

async function interrogateWd14() {
    if (state.currentIndex === -1) return;
    
    const imagePath = state.images[state.currentIndex];
    
    // Calculate crop params (Reuse logic)
    const workspaceRect = els.workspace.getBoundingClientRect();
    const cropRect = els.cropBox.getBoundingClientRect();
    
    const cropX_in_workspace = cropRect.left - workspaceRect.left;
    const cropY_in_workspace = cropRect.top - workspaceRect.top;
    
    const relativeX = cropX_in_workspace - state.transform.x;
    const relativeY = cropY_in_workspace - state.transform.y;
    
    const payload = {
        image_path: imagePath,
        crop_params: {
            x: Math.round(relativeX),
            y: Math.round(relativeY),
            width: state.cropSize.width,
            height: state.cropSize.height,
            scale: state.transform.scale
        }
    };
    
    try {
        els.statusMsg.textContent = "Interrogating WD1.4...";
        els.tagOutput.value = "Loading...";
        
        const res = await fetch('/api/interrogate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        
        if (data.success) {
            els.statusMsg.textContent = "Tags received";
            els.tagOutput.value = data.tags;
            renderTags();
        } else {
            els.statusMsg.textContent = "Error";
            els.tagOutput.value = "Error: " + data.message;
        }
    } catch (err) {
        console.error(err);
        els.statusMsg.textContent = "Error";
        els.tagOutput.value = "Error calling backend";
    }
}

async function interrogateDoubao() {
    if (state.currentIndex === -1) return;
    
    const imagePath = state.images[state.currentIndex];
    const currentTags = els.tagOutput.value;
    
    // Calculate crop params (Reuse logic)
    const workspaceRect = els.workspace.getBoundingClientRect();
    const cropRect = els.cropBox.getBoundingClientRect();
    
    const cropX_in_workspace = cropRect.left - workspaceRect.left;
    const cropY_in_workspace = cropRect.top - workspaceRect.top;
    
    const relativeX = cropX_in_workspace - state.transform.x;
    const relativeY = cropY_in_workspace - state.transform.y;
    
    const payload = {
        image_path: imagePath,
        current_tags: currentTags,
        crop_params: {
            x: Math.round(relativeX),
            y: Math.round(relativeY),
            width: state.cropSize.width,
            height: state.cropSize.height,
            scale: state.transform.scale
        }
    };
    
    try {
        els.statusMsg.textContent = "Interrogating Doubao...";
        // Don't clear value, maybe append "..."? Or just show status
        
        const res = await fetch('/api/doubao_interrogate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        
        if (data.success) {
            els.statusMsg.textContent = "Doubao tags received";
            els.tagOutput.value = data.tags;
            renderTags();
        } else {
            els.statusMsg.textContent = "Error";
            alert("Doubao Error: " + data.message);
        }
    } catch (err) {
        console.error(err);
        els.statusMsg.textContent = "Error";
        alert("Error calling backend");
    }
}

// --- Save ---

async function saveImage() {
    if (state.currentIndex === -1) return;
    
    // Get selected output directories
    const checkboxes = els.outputList.querySelectorAll('input[type="checkbox"]:checked');
    const outputDirs = Array.from(checkboxes).map(cb => cb.value);
    
    if (outputDirs.length === 0) {
        alert("Please select at least one output directory.");
        return;
    }
    
    const imagePath = state.images[state.currentIndex];
    
    // Calculate crop params
    // Crop Box Rect relative to Workspace
    // Since Crop Box is centered:
    const workspaceRect = els.workspace.getBoundingClientRect();
    const cropRect = els.cropBox.getBoundingClientRect();
    
    const cropX_in_workspace = cropRect.left - workspaceRect.left;
    const cropY_in_workspace = cropRect.top - workspaceRect.top;
    
    // Image Layer pos in workspace is state.transform.x, y
    // The pixel offset of the crop box relative to the *scaled* image top-left:
    const relativeX = cropX_in_workspace - state.transform.x;
    const relativeY = cropY_in_workspace - state.transform.y;
    
    // These are the x, y we send to backend.
    // Backend will resize image by `state.transform.scale`, then crop at (relativeX, relativeY) with size (cropSize.width, cropSize.height)
    
    const payload = {
        image_path: imagePath,
        output_dirs: outputDirs,
        crop_params: {
            x: Math.round(relativeX),
            y: Math.round(relativeY),
            width: state.cropSize.width,
            height: state.cropSize.height,
            scale: state.transform.scale
        }
    };
    
    try {
        els.statusMsg.textContent = "Saving...";
        const res = await fetch('/api/save_image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        
        if (data.success) {
            els.statusMsg.textContent = `Saved to ${data.filenames.length} locations`;
            // Mark as processed visually
            const items = els.fileList.querySelectorAll('li');
            if (items[state.currentIndex]) items[state.currentIndex].classList.add('processed');
            
            // Do NOT go to next image automatically
            // nextImage(); 
        } else {
            alert("Save failed: " + data.message);
            els.statusMsg.textContent = "Error";
        }
    } catch (err) {
        console.error(err);
        els.statusMsg.textContent = "Error";
    }
}

function nextImage() {
    if (state.currentIndex < state.images.length - 1) {
        loadImage(state.currentIndex + 1);
    } else {
        alert("All images processed!");
    }
}

init();

// --- Tag Management ---

function renderTags() {
    const text = els.tagOutput.value;
    const tags = text.split(',').map(t => t.trim()).filter(t => t.length > 0);
    
    els.tagVisualList.innerHTML = '';
    
    tags.forEach(tag => {
        const tagEl = document.createElement('div');
        tagEl.className = 'tag-item';
        
        const span = document.createElement('span');
        span.textContent = tag;
        span.title = tag; // Tooltip for long tags
        
        const removeBtn = document.createElement('div');
        removeBtn.className = 'tag-remove';
        removeBtn.textContent = '\u00D7';
        removeBtn.onclick = () => removeTag(tag);
        
        tagEl.appendChild(span);
        tagEl.appendChild(removeBtn);
        
        els.tagVisualList.appendChild(tagEl);
    });
}

function removeTag(tagToRemove) {
    const text = els.tagOutput.value;
    let tags = text.split(',').map(t => t.trim()).filter(t => t.length > 0);
    
    const index = tags.indexOf(tagToRemove);
    if (index > -1) {
        tags.splice(index, 1);
    }
    
    els.tagOutput.value = tags.join(', ');
    renderTags();
}

