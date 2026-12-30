/**
 * Streaming Vector Artwork & Selective Part Editor for Smartboard.
 * Supports progressive chunk streaming (board_svg_patch) AND surgical edits
 * by targetPart id/data-part without wiping the rest of the board.
 */
export class SmartBoardSvgRenderer {
  private svgBuffer = '';
  private partMap: Record<string, string> = {};
  private cachedImage: HTMLImageElement | null = null;
  private isDirty = false;
  private lastBuildId = 0;

  public reset(): void {
    this.svgBuffer = '';
    this.partMap = {};
    this.cachedImage = null;
    this.isDirty = false;
  }

  public hasArtwork(): boolean {
    return this.svgBuffer.trim().length > 20;
  }

  public setFullSvg(svgText: string): void {
    const clean = this.sanitizeSvg(svgText);
    if (!clean) return;
    this.svgBuffer = clean;
    this.indexParts(clean);
    this.isDirty = true;
    void this.rasterize();
  }

  public appendChunk(chunk: string, isFinal = false): void {
    if (!chunk) return;
    this.svgBuffer += chunk;
    if (isFinal || this.svgBuffer.includes('</svg>')) {
      const clean = this.sanitizeSvg(this.svgBuffer);
      if (clean) {
        this.svgBuffer = clean;
        this.indexParts(clean);
      }
      this.isDirty = true;
      void this.rasterize();
    } else if (this.svgBuffer.includes('<svg') && (chunk.includes('</g>') || chunk.includes('/>'))) {
      this.isDirty = true;
      void this.rasterize();
    }
  }

  /**
   * Surgical edit: replaces or updates ONLY the named <g id="..."> / data-part="..." element
   * in the existing SVG artwork without wiping unrelated sections.
   */
  public editPart(targetPart: string, replacementFragment: string): boolean {
    if (!this.svgBuffer || !targetPart) return false;
    const safeTarget = targetPart.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanFrag = this.stripDangerousMarkup(replacementFragment);
    if (!safeTarget || !cleanFrag) return false;

    const parser = new DOMParser();
    const wrapped = this.ensureCompleteSvg(this.svgBuffer);
    const doc = parser.parseFromString(wrapped, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return false;

    const match =
      svgEl.querySelector(`#${CSS.escape(safeTarget)}`) ||
      svgEl.querySelector(`[data-part="${CSS.escape(safeTarget)}"]`) ||
      Array.from(svgEl.querySelectorAll('g')).find((g) =>
        (g.getAttribute('id') || g.getAttribute('data-name') || '').toLowerCase().includes(safeTarget.toLowerCase())
      );

    if (match) {
      const fragDoc = parser.parseFromString(
        `<svg xmlns="http://www.w3.org/2000/svg">${cleanFrag}</svg>`,
        'image/svg+xml'
      );
      const newChild = fragDoc.querySelector('svg')?.firstElementChild;
      if (newChild) {
        const imported = doc.importNode(newChild, true);
        if (!imported.getAttribute('id')) imported.setAttribute('id', safeTarget);
        match.replaceWith(imported);
        const serialized = new XMLSerializer().serializeToString(svgEl);
        this.svgBuffer = serialized;
        this.partMap[safeTarget] = cleanFrag;
        this.isDirty = true;
        void this.rasterize();
        return true;
      }
    }

    const closingIdx = this.svgBuffer.lastIndexOf('</svg>');
    if (closingIdx !== -1) {
      this.svgBuffer = `${this.svgBuffer.slice(0, closingIdx)}<g id="${safeTarget}">${cleanFrag}</g></svg>`;
      this.isDirty = true;
      void this.rasterize();
      return true;
    }
    return false;
  }

  public getImageForDraw(): HTMLImageElement | null {
    if (this.isDirty) {
      void this.rasterize();
    }
    return this.cachedImage;
  }

  private stripDangerousMarkup(raw: string): string {
    return raw
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
  }

  private ensureCompleteSvg(raw: string): string {
    let s = this.stripDangerousMarkup(raw).trim();
    const startIdx = s.indexOf('<svg');
    if (startIdx > 0) s = s.slice(startIdx);
    if (!s.startsWith('<svg')) {
      s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520">${s}`;
    }
    if (!s.includes('xmlns=')) {
      s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!s.includes('</svg>')) {
      s = `${s}</svg>`;
    }
    return s;
  }

  private sanitizeSvg(raw: string): string {
    const cleaned = this.ensureCompleteSvg(raw);
    return cleaned.length > 20 ? cleaned : '';
  }

  private indexParts(svgText: string): void {
    try {
      const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      doc.querySelectorAll('g[id], [data-part]').forEach((el) => {
        const id = el.getAttribute('id') || el.getAttribute('data-part') || '';
        if (id) this.partMap[id] = el.outerHTML;
      });
    } catch {
      // ignore partial SVG parse while streaming
    }
  }

  private async rasterize(): Promise<void> {
    this.isDirty = false;
    const buildId = ++this.lastBuildId;
    const completeSvg = this.ensureCompleteSvg(this.svgBuffer);
    try {
      const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(completeSvg)}`;
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG rasterize failed'));
        img.src = encoded;
      });
      if (buildId === this.lastBuildId) {
        this.cachedImage = img;
      }
    } catch {
      // ignore incomplete streaming chunks until valid
    }
  }
}
