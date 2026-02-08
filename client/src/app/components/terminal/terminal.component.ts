import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IDecoration, Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';

type MatchEntry = {
  id: number;
  text: string;
  keyword: string;
  line: number;
  ts: number;
  isHttp: boolean;
  decoration?: IDecoration;
};

type TerminalSession = {
  id: string;
  name: string;
  draftName: string;
  editing: boolean;
  term: Terminal | null;
  fitAddon: FitAddon | null;
  ws: WebSocket | null;
  matches: MatchEntry[];
  keywordCounts: Record<string, number>;
  lastScannedLine: number;
  matchId: number;
};

@Component({
  selector: 'app-terminal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './terminal.component.html',
  styleUrl: './terminal.component.scss'
})
export class TerminalComponent implements AfterViewInit, OnDestroy {
  @ViewChildren('terminalContainer') terminalContainers!: QueryList<ElementRef<HTMLDivElement>>;
  @ViewChild('contextMenuEl') contextMenuEl?: ElementRef<HTMLDivElement>;

  readonly defaultKeywords = [
    'error',
    'fail',
    'failed',
    'warning',
    'warn',
    'unknown',
    'err',
    'exception',
    'http',
    'status',
    'status code',
    '4xx',
    '5xx',
    '400',
    '401',
    '403',
    '404',
    '408',
    '409',
    '429',
    '500',
    '502',
    '503',
    '504'
  ];

  keywordInput = '';
  sessions: TerminalSession[] = [];
  activeSessionId = '';
  contextMenu = { visible: false, x: 0, y: 0, sessionId: '' };

  private resizeListener = () => this.activeSession?.fitAddon?.fit();
  private readonly matchLimit = 200;
  private readonly wsUrl = 'ws://localhost:3000/ws';

  ngAfterViewInit(): void {
    if (this.sessions.length === 0) {
      this.addSession();
    } else {
      this.attachSessionTerminals();
    }

    this.terminalContainers.changes.subscribe(() => {
      this.attachSessionTerminals();
    });

    window.addEventListener('resize', this.resizeListener);
  }

  ngOnDestroy(): void {
    window.removeEventListener('resize', this.resizeListener);
    for (const session of this.sessions) {
      session.ws?.close();
      session.term?.dispose();
    }
  }

  get activeSession(): TerminalSession | undefined {
    return this.sessions.find((session) => session.id === this.activeSessionId);
  }

  get activeMatches(): MatchEntry[] {
    return this.activeSession?.matches ?? [];
  }

  get activeKeywordCounts(): Record<string, number> {
    return this.activeSession?.keywordCounts ?? {};
  }

  addSession(): void {
    const id = `session-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const name = `Session ${this.sessions.length + 1}`;
    this.sessions.push({
      id,
      name,
      draftName: name,
      editing: false,
      term: null,
      fitAddon: null,
      ws: null,
      matches: [],
      keywordCounts: {},
      lastScannedLine: 0,
      matchId: 0
    });
    this.activeSessionId = id;
    queueMicrotask(() => this.attachSessionTerminals());
  }

  setActiveSession(sessionId: string): void {
    this.activeSessionId = sessionId;
    queueMicrotask(() => {
      const session = this.activeSession;
      session?.fitAddon?.fit();
      session?.term?.focus();
    });
  }

  @HostListener('document:click', ['$event'])
  closeContextMenu(event: MouseEvent): void {
    if (!this.contextMenu.visible) {
      return;
    }
    const menu = this.contextMenuEl?.nativeElement;
    if (menu && event.target instanceof Node && menu.contains(event.target)) {
      return;
    }
    this.contextMenu.visible = false;
  }

  openContextMenu(event: MouseEvent, sessionId: string): void {
    event.preventDefault();
    this.contextMenu = {
      visible: true,
      x: event.clientX,
      y: event.clientY,
      sessionId
    };
  }

  startRename(sessionId: string): void {
    const session = this.sessions.find((item) => item.id === sessionId);
    if (!session) {
      return;
    }
    this.contextMenu.visible = false;
    session.draftName = session.name;
    session.editing = true;
    queueMicrotask(() => {
      const input = document.querySelector<HTMLInputElement>(`#rename-${session.id}`);
      input?.focus();
      input?.select();
    });
  }

  commitRename(sessionId: string): void {
    const session = this.sessions.find((item) => item.id === sessionId);
    if (!session) {
      return;
    }
    const nextName = session.draftName.trim();
    if (nextName) {
      session.name = nextName;
    }
    session.editing = false;
  }

  cancelRename(sessionId: string): void {
    const session = this.sessions.find((item) => item.id === sessionId);
    if (!session) {
      return;
    }
    session.draftName = session.name;
    session.editing = false;
  }

  deleteSession(sessionId: string): void {
    const index = this.sessions.findIndex((item) => item.id === sessionId);
    if (index === -1) {
      return;
    }
    this.contextMenu.visible = false;
    const [removed] = this.sessions.splice(index, 1);
    removed?.ws?.close();
    removed?.term?.dispose();
    if (this.activeSessionId === sessionId) {
      const next = this.sessions[index] ?? this.sessions[index - 1];
      this.activeSessionId = next?.id ?? '';
    }
    if (this.sessions.length === 0) {
      this.addSession();
    } else {
      queueMicrotask(() => this.activeSession?.fitAddon?.fit());
    }
  }

  handleDeleteKey(): void {
    if (this.activeSessionId) {
      this.deleteSession(this.activeSessionId);
    }
  }

  clearMatches(): void {
    const session = this.activeSession;
    if (!session) {
      return;
    }
    for (const match of session.matches) {
      match.decoration?.dispose();
    }
    session.matches = [];
    session.keywordCounts = {};
  }

  scrollToMatch(matchLine: number): void {
    const session = this.activeSession;
    if (!session?.term) {
      return;
    }
    session.term.scrollToLine(matchLine);
    session.term.focus();
  }

  get activeKeywords(): string[] {
    const raw = `${this.defaultKeywords.join(',')},${this.keywordInput}`;
    const tokens = raw
      .split(/[\s,]+/g)
      .map((token) => token.trim().toLowerCase())
      .filter(Boolean);
    return Array.from(new Set(tokens));
  }

  private attachSessionTerminals(): void {
    for (const session of this.sessions) {
      if (session.term) {
        continue;
      }
      const container = this.findContainer(session.id);
      if (!container) {
        continue;
      }
      session.term = new Terminal({ allowProposedApi: true });
      session.fitAddon = new FitAddon();
      session.term.loadAddon(session.fitAddon);
      session.term.open(container);
      session.fitAddon.fit();

      session.ws = new WebSocket(this.wsUrl);
      session.ws.onmessage = (event) => {
        session.term?.write(event.data, () => this.scanForMatches(session.id));
      };
      session.ws.onopen = () => {
        if (this.activeSessionId === session.id) {
          session.term?.focus();
        }
      };
      session.term.onData((data) => {
        if (session.ws?.readyState === WebSocket.OPEN) {
          session.ws.send(data);
        }
      });
    }
  }

  private findContainer(sessionId: string): HTMLDivElement | null {
    const containers = this.terminalContainers?.toArray() ?? [];
    const found = containers.find(
      (item) => item.nativeElement.dataset['sessionId'] === sessionId
    );
    return found?.nativeElement ?? null;
  }

  private scanForMatches(sessionId: string): void {
    const session = this.sessions.find((item) => item.id === sessionId);
    if (!session?.term) {
      return;
    }

    const buffer = session.term.buffer.active;
    const currentLine = buffer.baseY + buffer.cursorY;
    const startLine = Math.max(0, session.lastScannedLine);
    const endLine = Math.max(currentLine, startLine);
    const keywords = this.activeKeywords;

    for (let lineIndex = startLine; lineIndex <= endLine; lineIndex += 1) {
      const line = buffer.getLine(lineIndex);
      if (!line || line.isWrapped) {
        continue;
      }
      const text = this.getFullLineText(buffer, lineIndex);
      if (!text) {
        continue;
      }
      const lower = text.toLowerCase();
      let matchedKeyword: string | null = null;
      for (const keyword of keywords) {
        if (lower.includes(keyword)) {
          matchedKeyword = keyword;
          break;
        }
      }
      if (!matchedKeyword) {
        continue;
      }

      const decoration = this.createLineDecoration(
        session.term,
        lineIndex,
        currentLine,
        matchedKeyword
      );
      const isHttp = this.isHttpKeyword(matchedKeyword);
      const match = {
        id: ++session.matchId,
        text,
        keyword: matchedKeyword,
        line: lineIndex,
        ts: Date.now(),
        isHttp,
        decoration
      };

      session.matches.push(match);
      session.keywordCounts[matchedKeyword] = (session.keywordCounts[matchedKeyword] || 0) + 1;

      while (session.matches.length > this.matchLimit) {
        const removed = session.matches.shift();
        if (removed) {
          removed.decoration?.dispose();
          session.keywordCounts[removed.keyword] = Math.max(
            0,
            (session.keywordCounts[removed.keyword] || 1) - 1
          );
          if (session.keywordCounts[removed.keyword] === 0) {
            delete session.keywordCounts[removed.keyword];
          }
        }
      }
    }

    session.lastScannedLine = endLine;
  }

  private getFullLineText(buffer: Terminal['buffer']['active'], lineIndex: number): string {
    const line = buffer.getLine(lineIndex);
    if (!line) {
      return '';
    }

    let text = line.translateToString(true);
    let nextIndex = lineIndex + 1;
    while (nextIndex < buffer.length) {
      const nextLine = buffer.getLine(nextIndex);
      if (!nextLine || !nextLine.isWrapped) {
        break;
      }
      text += nextLine.translateToString(true);
      nextIndex += 1;
    }

    return text;
  }

  private createLineDecoration(
    term: Terminal,
    lineIndex: number,
    currentLine: number,
    matchedKeyword: string
  ): IDecoration | undefined {
    const offset = lineIndex - currentLine;
    const marker = term.registerMarker(offset);
    if (!marker) {
      return undefined;
    }
    const color = this.isHttpKeyword(matchedKeyword) ? '#1f3a5f' : '#3a1b1b';
    return term.registerDecoration({
      marker,
      x: 0,
      width: term.cols,
      height: 1,
      backgroundColor: color,
      layer: 'bottom'
    });
  }

  private isHttpKeyword(keyword: string): boolean {
    const normalized = keyword.toLowerCase();
    if (normalized === 'http' || normalized === 'status' || normalized === 'status code') {
      return true;
    }
    if (normalized === '4xx' || normalized === '5xx') {
      return true;
    }
    return /^\d{3}$/.test(normalized);
  }
}
