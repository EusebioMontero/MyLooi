"""Prepara el modelo SFace para la web: de 37 MB a 10 MB.

Fusiona las BatchNorm y guarda los pesos en 8 bits (uno por canal). Los
cálculos siguen siendo en coma flotante, así que la huella no cambia apenas.

  pip install onnx onnxruntime numpy
  python tools/sface_int8.py face_recognition_sface_2021dec.onnx web/models/sface_int8.onnx

Original (Apache-2.0): https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface
"""
import os
import sys
import tempfile

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper

src, dst = sys.argv[1:3]

# Los pesos vienen también como entradas del modelo, y así no se pueden fusionar
model = onnx.load(src)
weights = {t.name for t in model.graph.initializer}
inputs = [i for i in model.graph.input if i.name not in weights]
del model.graph.input[:]
model.graph.input.extend(inputs)
model.ir_version = max(model.ir_version, 7)

with tempfile.TemporaryDirectory() as tmp:
    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    opts.optimized_model_filepath = os.path.join(tmp, 'opt.onnx')
    ort.InferenceSession(model.SerializeToString(), opts, providers=['CPUExecutionProvider'])
    model = onnx.load(opts.optimized_model_filepath)

graph = model.graph
big = {n.input[1] for n in graph.node if n.op_type in ('Conv', 'Gemm')}
tensors, dequant = [], []
for t in graph.initializer:
    a = numpy_helper.to_array(t)
    if t.name not in big or a.size < 2000:
        tensors.append(t)
        continue
    scale = np.abs(a).reshape(a.shape[0], -1).max(1) / 127
    scale[scale == 0] = 1
    q = np.clip(np.round(a / scale.reshape((-1,) + (1,) * (a.ndim - 1))), -127, 127).astype(np.int8)
    names = [f'{t.name}_{s}' for s in ('q', 'scale', 'zero')]
    for name, value in zip(names, (q, scale.astype(np.float32), np.zeros(len(scale), np.int8))):
        tensors.append(numpy_helper.from_array(value, name))
    dequant.append(helper.make_node('DequantizeLinear', names, [t.name], axis=0))

nodes = list(graph.node)
del graph.node[:], graph.initializer[:], graph.value_info[:]
graph.node.extend(dequant + nodes)
graph.initializer.extend(tensors)
del model.opset_import[:]
model.opset_import.extend([helper.make_opsetid('', 13)])  # DequantizeLinear por canal
model.ir_version = 7
onnx.checker.check_model(model)
onnx.save(model, dst)
print({o: sum(n.op_type == o for n in graph.node) for o in sorted({n.op_type for n in graph.node})})
