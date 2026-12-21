// Model registry. Files are served from /public/models. Edit here to add or swap a model.
module.exports = [
  { id: "tv", dataset: "Roboflow Universe: deteksi-smart-tv / finding-smart-tv v1 (YOLOv11 export). 210 train / 20 valid images.", limitations: "Single class. Validated on only 20 images, so its scores are less reliable. Sensitive to occlusion, glare, low light and extreme angles.", label: "Smart TV", className: "smart-tv", file: "models/tv.onnx", size: 640, color: "#3D6BFF",
    description: "Detects a smart television in a room scene." },
  { id: "refrigerator", dataset: "Roboflow Universe: aliym-altymyshev-f0adz / refrigerator-apjzj v1 (CC BY 4.0). 728 train / 243 test images (test also used as validation).", limitations: "Single class. Reported scores come from the same images used to pick the best checkpoint. Weaker on partly hidden or unusual fridges.", label: "Refrigerator", className: "refrigerator", file: "models/refrigerator.onnx", size: 640, color: "#0FB58A",
    description: "Detects a refrigerator in a room scene." },
  { id: "router", dataset: "Roboflow Universe: demo-gu3hz / router-juqmt v2 (CC BY 4.0). 1,809 train / 319 valid images (grouped 85/15 split, seed 42).", limitations: "Single class (trained label OK_Router). Small objects, cables and similar boxes can cause misses or false boxes. Camera frames may differ from the training photos.", label: "Router", className: "OK_Router", file: "models/router.onnx", size: 640, color: "#FF7A3D",
    description: "Detects a Wi-Fi router." }
];
