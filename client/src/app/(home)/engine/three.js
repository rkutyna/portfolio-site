// The slice of three.js the field trip uses. main.js imports this module (dynamically)
// instead of the whole 'three' namespace, so webpack can drop the classes nobody
// names (loaders, animation, audio, other cameras/geometries/materials...).
// library.js receives the same object. Add a name here before using THREE.<Name>.
export {
  WebGLRenderer, WebGLRenderTarget, DepthTexture, HalfFloatType, UnsignedIntType, SRGBColorSpace, RepeatWrapping,
  Scene, Group, Mesh, InstancedMesh, PerspectiveCamera, OrthographicCamera, Fog, HemisphereLight, DirectionalLight, Raycaster,
  BufferGeometry, BufferAttribute, Float32BufferAttribute,
  PlaneGeometry, BoxGeometry, CylinderGeometry, ConeGeometry, IcosahedronGeometry, SphereGeometry, CircleGeometry, LatheGeometry, ExtrudeGeometry, Shape,
  MeshLambertMaterial, MeshBasicMaterial, ShaderMaterial, CanvasTexture, DoubleSide, BackSide,
  Vector2, Vector3, Matrix4, Quaternion, Color,
} from 'three';
