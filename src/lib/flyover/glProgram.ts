/** One shader program of the flyover's own, and where its settings go. */
export interface GlProgram {
  program: WebGLProgram;
  /** A uniform by its name; null for one the shader does not use, which
   *  WebGL takes and ignores. */
  at: (name: string) => WebGLUniformLocation | null;
}

/** Compiles the pair, or throws what the phone's driver said. */
export function compileProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string
): GlProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("no shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(program, shader);
    // Marked now, freed with the program.
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "program");
  const found = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at: (name) => {
      if (!found.has(name))
        found.set(name, gl.getUniformLocation(program, name));
      return found.get(name) ?? null;
    },
  };
}
