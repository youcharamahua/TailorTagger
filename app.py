import os
import json
import tkinter as tk
from tkinter import filedialog
from flask import Flask, render_template, request, jsonify, send_file
from PIL import Image
import threading
import queue

app = Flask(__name__)

# Initialize Tkinter root for dialogs (hidden)
root = tk.Tk()
root.withdraw()
root.attributes('-topmost', True)

# Queue for communication between Flask threads and Main (GUI) thread
gui_queue = queue.Queue()

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.bmp', '.webp'}

def ask_directory_thread_safe(title="Select Directory"):
    """
    Sends a request to the main thread to open a directory dialog.
    Blocks until the user selects a directory or cancels.
    """
    response_queue = queue.Queue()
    gui_queue.put(('dir', title, response_queue))
    return response_queue.get()

def get_leaf_folders(path):
    leafs = []
    for root_dir, dirs, files in os.walk(path):
        if not dirs:
            leafs.append(root_dir)
    return leafs

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/select_root', methods=['POST'])
def select_root():
    # Use thread-safe call
    folder_path = ask_directory_thread_safe("Select Root Directory")
    
    if not folder_path:
        return jsonify({'success': False, 'message': 'No directory selected'})
    
    images = []
    for r, d, f in os.walk(folder_path):
        for file in f:
            if os.path.splitext(file)[1].lower() in IMAGE_EXTENSIONS:
                full_path = os.path.join(r, file)
                images.append(full_path)
    
    return jsonify({'success': True, 'images': images, 'root': folder_path})

@app.route('/api/add_output_root', methods=['POST'])
def add_output_root():
    # Use thread-safe call
    folder_path = ask_directory_thread_safe("Select Output Parent Directory")
    
    if not folder_path:
        return jsonify({'success': False, 'message': 'No directory selected'})
    
    leafs = get_leaf_folders(folder_path)
    return jsonify({'success': True, 'leafs': leafs, 'root': folder_path})

@app.route('/api/get_image')
def get_image():
    image_path = request.args.get('path')
    if not image_path or not os.path.exists(image_path):
        return "Image not found", 404
    return send_file(image_path)

@app.route('/api/save_image', methods=['POST'])
def save_image():
    data = request.json
    image_path = data.get('image_path')
    output_dirs = data.get('output_dirs')
    crop_params = data.get('crop_params')
    
    if not image_path or not output_dirs or not crop_params:
        return jsonify({'success': False, 'message': 'Missing parameters'}), 400
        
    try:
        # Parse params
        x = int(crop_params['x'])
        y = int(crop_params['y'])
        width = int(crop_params['width'])
        height = int(crop_params['height'])
        scale = float(crop_params['scale'])
        
        # Open image
        img = Image.open(image_path)
        
        # 1. Resize (Resample)
        # Calculate new dimensions based on scale
        new_w = int(img.width * scale)
        new_h = int(img.height * scale)
        
        # Use LANCZOS for high quality
        img_resized = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
        
        # 2. Crop
        # The x, y passed from frontend are relative to the *scaled* image top-left
        # But we need to handle if the crop box goes outside the image (padding)
        # The requirement says: "Allow free scaling, fill with black/transparent if whitespace"
        
        # Create a new blank image (RGBA) with the target size
        final_img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
        
        # Calculate the paste position
        # The crop rectangle in the resized image is (x, y, x+width, y+height)
        # We want to take that region from img_resized.
        # However, x and y can be negative (if image is moved to the right/down)
        # or x+width > new_w (if image is moved left/up)
        
        # Intersection logic:
        # Source rect in img_resized:
        src_x = max(0, x)
        src_y = max(0, y)
        src_r = min(new_w, x + width)
        src_b = min(new_h, y + height)
        
        # If there is an intersection
        if src_r > src_x and src_b > src_y:
            crop_w = src_r - src_x
            crop_h = src_b - src_y
            
            # Crop from resized image
            part = img_resized.crop((src_x, src_y, src_r, src_b))
            
            # Destination position in final_img
            dst_x = src_x - x
            dst_y = src_y - y
            
            final_img.paste(part, (dst_x, dst_y))
            
        # 3. Save to all selected directories
        saved_files = []
        for output_dir in output_dirs:
            if not os.path.exists(output_dir):
                continue
                
            # Find next filename
            existing_files = [f for f in os.listdir(output_dir) if f.lower().endswith('.png')]
            max_num = 0
            for f in existing_files:
                try:
                    num = int(os.path.splitext(f)[0])
                    if num > max_num:
                        max_num = num
                except ValueError:
                    pass
            
            new_filename = f"{max_num + 1:04d}.png"
            save_path = os.path.join(output_dir, new_filename)
            
            final_img.save(save_path, 'PNG')
            saved_files.append(f"{os.path.basename(output_dir)}/{new_filename}")
        
        return jsonify({'success': True, 'filenames': saved_files})
        
    except Exception as e:
        print(f"Error saving image: {e}")
        return jsonify({'success': False, 'message': str(e)}), 500

def process_gui_queue():
    """
    Check the queue for GUI tasks and execute them in the main thread.
    """
    try:
        while True:
            # Non-blocking get
            task = gui_queue.get_nowait()
            task_type, title, response_queue = task
            
            if task_type == 'dir':
                root.lift()
                # Force focus
                root.focus_force()
                path = filedialog.askdirectory(title=title)
                response_queue.put(path)
            
            gui_queue.task_done()
    except queue.Empty:
        pass
    
    # Schedule next check
    root.after(100, process_gui_queue)

def run_flask():
    # Disable reloader to prevent main thread issues
    app.run(debug=True, port=5000, use_reloader=False)

if __name__ == '__main__':
    # Start Flask in a separate thread
    flask_thread = threading.Thread(target=run_flask)
    flask_thread.daemon = True
    flask_thread.start()
    
    print("Starting TailorTagger...")
    print("Please open http://127.0.0.1:5000 in your browser.")
    
    # Start the GUI event loop in the main thread
    root.after(100, process_gui_queue)
    root.mainloop()
