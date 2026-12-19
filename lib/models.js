// Model registry. Files are served from /public/models. Edit here to add or swap a model.
module.exports = [
  { id: "tv", label: "Smart TV", className: "smart-tv", file: "models/tv.onnx", size: 640, color: "#3D6BFF",
    description: "Detects a smart television in a room scene." },
  { id: "refrigerator", label: "Refrigerator", className: "refrigerator", file: "models/refrigerator.onnx", size: 640, color: "#0FB58A",
    description: "Detects a refrigerator in a room scene." },
  { id: "router", label: "Router", className: "OK_Router", file: "models/router.onnx", size: 640, color: "#FF7A3D",
    description: "Detects a Wi-Fi router." }
];
