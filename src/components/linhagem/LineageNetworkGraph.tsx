"use client";

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  MarkerType,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { toPng } from 'html-to-image';
import { ZoomIn, ZoomOut, Maximize2, Tag, Download, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ExecutiveEdgeData, LineageDocNodeData } from '@/types/lineage.types';
import type { ElkNode } from 'elkjs/lib/elk-api';
import {
  LineageDocNode,
  LINEAGE_NODE_WIDTH,
  LINEAGE_NODE_HEIGHT,
  type LineageFlowNode,
} from './LineageDocNode';
import {
  LineageFlowEdge,
  SelfLoopEdge,
  resolveEdgeColor,
  type LineageFlowEdgeType,
  type SelfLoopEdgeType,
} from './LineageGraphEdges';

interface LineageNetworkGraphProps {
  nodes: LineageDocNodeData[];
  edges: ExecutiveEdgeData[];
  focusDocId: number | null;
  isDark: boolean;
  onInspectNode: (docId: number) => void;
  onInspectEdge: (edge: ExecutiveEdgeData) => void;
  onFocusDoc: (docId: number) => void;
}

type AnyLineageEdge = LineageFlowEdgeType | SelfLoopEdgeType;

const nodeTypes = {
  lineageDoc: LineageDocNode,
};

const edgeTypes = {
  lineageFlow: LineageFlowEdge,
  selfLoop: SelfLoopEdge,
};

function computeConnectedChain(
  startDocId: string,
  edges: ExecutiveEdgeData[]
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([`doc_${startDocId}`]);
  const edgeIds = new Set<string>();

  const upQueue = [startDocId];
  const upSeen = new Set<string>([startDocId]);
  while (upQueue.length > 0) {
    const curr = upQueue.shift()!;
    for (const e of edges) {
      if (e.targetDocId === curr) {
        edgeIds.add(e.id);
        nodeIds.add(`doc_${e.sourceDocId}`);
        if (!upSeen.has(e.sourceDocId)) {
          upSeen.add(e.sourceDocId);
          upQueue.push(e.sourceDocId);
        }
      }
    }
  }

  const downQueue = [startDocId];
  const downSeen = new Set<string>([startDocId]);
  while (downQueue.length > 0) {
    const curr = downQueue.shift()!;
    for (const e of edges) {
      if (e.sourceDocId === curr) {
        edgeIds.add(e.id);
        nodeIds.add(`doc_${e.targetDocId}`);
        if (!downSeen.has(e.targetDocId)) {
          downSeen.add(e.targetDocId);
          downQueue.push(e.targetDocId);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}

function LineageNetworkGraphInner({
  nodes,
  edges,
  focusDocId,
  isDark,
  onInspectNode,
  onInspectEdge,
  onFocusDoc,
}: LineageNetworkGraphProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<LineageFlowNode>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<AnyLineageEdge>([]);
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const [layouting, setLayouting] = useState(true);
  const [showLabels, setShowLabels] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const callbacksRef = useRef({ onInspectNode, onInspectEdge, onFocusDoc });
  useEffect(() => {
    callbacksRef.current = { onInspectNode, onInspectEdge, onFocusDoc };
  }, [onInspectNode, onInspectEdge, onFocusDoc]);

  // 1. Run ELKjs orthogonal layered layout whenever topology changes
  useEffect(() => {
    let cancelled = false;

    async function runElkLayout() {
      if (nodes.length === 0) {
        setPositions(new Map());
        setLayouting(false);
        return;
      }

      setLayouting(true);
      try {
        const elkMod = await import('elkjs/lib/elk.bundled.js');
        if (cancelled) return;

        const ElkCtor =
          (elkMod as unknown as { default?: new () => { layout: (g: ElkNode) => Promise<ElkNode> } }).default ??
          (elkMod as unknown as new () => { layout: (g: ElkNode) => Promise<ElkNode> });
        const elk = new ElkCtor();

        const validNodeIds = new Set(nodes.map((n) => n.id));
        const elkEdges = edges
          .filter(
            (e) =>
              e.sourceDocId !== e.targetDocId &&
              validNodeIds.has(`doc_${e.sourceDocId}`) &&
              validNodeIds.has(`doc_${e.targetDocId}`)
          )
          .map((e) => ({
            id: e.id,
            sources: [`doc_${e.sourceDocId}`],
            targets: [`doc_${e.targetDocId}`],
          }));

        const elkGraph: ElkNode = {
          id: 'root',
          layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': 'RIGHT',
            'elk.edgeRouting': 'ORTHOGONAL',
            'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
            'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
            'elk.separateConnectedComponents': 'true',
            'elk.spacing.nodeNode': '48',
            'elk.layered.spacing.nodeNodeBetweenLayers': '140',
            'elk.spacing.componentComponent': '80',
            'elk.padding': '[top=64,left=48,bottom=48,right=48]',
          },
          children: nodes.map((n) => ({
            id: n.id,
            width: LINEAGE_NODE_WIDTH,
            height: LINEAGE_NODE_HEIGHT,
          })),
          edges: elkEdges,
        };

        const laidOut = await elk.layout(elkGraph);
        if (cancelled) return;

        const nextPos = new Map<string, { x: number; y: number }>();
        (laidOut.children || []).forEach((child: ElkNode) => {
          nextPos.set(child.id, {
            x: child.x ?? 0,
            y: child.y ?? 0,
          });
        });

        setPositions(nextPos);
        requestAnimationFrame(() => {
          if (!cancelled) {
            fitView({ padding: 0.14, duration: 250 });
          }
        });
      } catch (err) {
        console.error('[LineageNetworkGraph] Erro no layout ELK:', err);
      } finally {
        if (!cancelled) setLayouting(false);
      }
    }

    runElkLayout();
    return () => {
      cancelled = true;
    };
  }, [nodes, edges, fitView]);

  // 2. Compute active highlight chain on hover
  const highlightSet = useMemo(() => {
    if (hoveredNodeId) {
      const rawDocId = hoveredNodeId.replace(/^doc_/, '');
      const chain = computeConnectedChain(rawDocId, edges);
      chain.edgeIds.add(`self_${rawDocId}`);
      return chain;
    }

    if (hoveredEdgeId) {
      if (hoveredEdgeId.startsWith('self_')) {
        const docId = hoveredEdgeId.replace(/^self_/, '');
        return {
          nodeIds: new Set<string>([`doc_${docId}`]),
          edgeIds: new Set<string>([hoveredEdgeId]),
        };
      }
      const edge = edges.find((e) => e.id === hoveredEdgeId);
      if (edge) {
        return {
          nodeIds: new Set<string>([`doc_${edge.sourceDocId}`, `doc_${edge.targetDocId}`]),
          edgeIds: new Set<string>([edge.id]),
        };
      }
    }

    return null;
  }, [hoveredNodeId, hoveredEdgeId, edges]);

  // 3. Build/update React Flow nodes when layout positions or highlight/theme change
  useEffect(() => {
    if (nodes.length === 0) {
      setRfNodes([]);
      return;
    }

    setRfNodes((prev) => {
      const prevPosMap = new Map(prev.map((n) => [n.id, n.position]));
      return nodes.map((doc) => {
        const pos = positions.get(doc.id) || prevPosMap.get(doc.id) || { x: 0, y: 0 };
        const isHighlighted = highlightSet ? highlightSet.nodeIds.has(doc.id) : false;
        const isDimmed = highlightSet ? !isHighlighted : false;

        return {
          id: doc.id,
          type: 'lineageDoc',
          position: pos,
          data: {
            doc,
            isFocus: focusDocId === doc.docId,
            isDark,
            isHighlighted,
            isDimmed,
            onInspectNode: (id: number) => callbacksRef.current.onInspectNode(id),
            onFocusDoc: (id: number) => callbacksRef.current.onFocusDoc(id),
          },
        };
      });
    });
  }, [nodes, positions, focusDocId, isDark, highlightSet, setRfNodes]);

  // 4. Build/update React Flow edges (including Self-Loop edges for selfLinksCount > 0)
  useEffect(() => {
    const validNodeIds = new Set(nodes.map((n) => n.id));
    const flowEdges: AnyLineageEdge[] = [];

    for (const e of edges) {
      const sourceId = `doc_${e.sourceDocId}`;
      const targetId = `doc_${e.targetDocId}`;
      if (!validNodeIds.has(sourceId) || !validNodeIds.has(targetId) || sourceId === targetId) {
        continue;
      }

      const isHighlighted = highlightSet ? highlightSet.edgeIds.has(e.id) : false;
      const isDimmed = highlightSet ? !isHighlighted : false;
      const color = resolveEdgeColor(e, isDark);

      flowEdges.push({
        id: e.id,
        source: sourceId,
        target: targetId,
        type: 'lineageFlow',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
          width: 16,
          height: 16,
        },
        data: {
          rawEdge: e,
          isDark,
          showLabel: showLabels,
          isHighlighted,
          isDimmed,
          onInspectEdge: (raw: ExecutiveEdgeData) => callbacksRef.current.onInspectEdge(raw),
        },
      });
    }

    // Add self-loop edges for documents that copy/feed themselves
    for (const doc of nodes) {
      if (doc.selfLinksCount <= 0) continue;
      const selfId = `self_${doc.docId}`;
      const isHighlighted = highlightSet ? highlightSet.edgeIds.has(selfId) : false;
      const isDimmed = highlightSet ? !isHighlighted : false;
      const selfColor = isDark ? '#F59E0B' : '#D97706';

      flowEdges.push({
        id: selfId,
        source: doc.id,
        target: doc.id,
        sourceHandle: 'self-source',
        targetHandle: 'self-target',
        type: 'selfLoop',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: selfColor,
          width: 14,
          height: 14,
        },
        data: {
          docId: doc.docId,
          selfLinksCount: doc.selfLinksCount,
          isDark,
          showLabel: showLabels,
          isHighlighted,
          isDimmed,
          onInspectNode: (id: number) => callbacksRef.current.onInspectNode(id),
        },
      });
    }

    setRfEdges(flowEdges);
  }, [nodes, edges, isDark, showLabels, highlightSet, setRfEdges]);

  const handleExportPng = useCallback(async () => {
    const el = wrapperRef.current;
    if (!el || exporting) return;
    setExporting(true);
    try {
      const dataUrl = await toPng(el, {
        backgroundColor: isDark ? '#141312' : '#F0EEE9',
        pixelRatio: 2,
        filter: (node) => {
          if (node instanceof HTMLElement) {
            if (node.dataset.exportIgnore === 'true') return false;
            if (node.classList.contains('react-flow__minimap')) return false;
          }
          return true;
        },
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `linhagem-documentos-${focusDocId || 'global'}.png`;
      link.click();
    } catch (err) {
      console.error('[LineageNetworkGraph] Erro ao exportar PNG:', err);
    } finally {
      setExporting(false);
    }
  }, [isDark, focusDocId, exporting]);

  const handleEdgeClick = useCallback((_: React.MouseEvent, edge: Edge) => {
    if (edge.type === 'selfLoop') {
      const docId = Number((edge.data as SelfLoopEdgeType['data'])?.docId);
      if (docId) callbacksRef.current.onInspectNode(docId);
      return;
    }
    const rawEdge = (edge.data as LineageFlowEdgeType['data'])?.rawEdge;
    if (rawEdge) callbacksRef.current.onInspectEdge(rawEdge);
  }, []);

  return (
    <div ref={wrapperRef} className="relative w-full h-full">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeClick={(_, node) => callbacksRef.current.onInspectNode(node.data.doc.docId)}
        onNodeDoubleClick={(_, node) => callbacksRef.current.onFocusDoc(node.data.doc.docId)}
        onNodeMouseEnter={(_, node) => setHoveredNodeId(node.id)}
        onNodeMouseLeave={() => setHoveredNodeId(null)}
        onEdgeClick={handleEdgeClick}
        onEdgeMouseEnter={(_, edge) => setHoveredEdgeId(edge.id)}
        onEdgeMouseLeave={() => setHoveredEdgeId(null)}
        minZoom={0.18}
        maxZoom={2.2}
        proOptions={{ hideAttribution: true }}
        colorMode={isDark ? 'dark' : 'light'}
        fitView
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color={isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}
        />
        <MiniMap
          pannable
          zoomable
          position="bottom-right"
          className="!bottom-14 !right-4 !rounded-2xl !border !border-[var(--border-subtle)] !shadow-lg overflow-hidden"
          bgColor={isDark ? '#1B1A18' : '#FFFFFF'}
          maskColor={isDark ? 'rgba(20, 19, 18, 0.7)' : 'rgba(240, 238, 233, 0.7)'}
          nodeColor={(n) => {
            const d = (n.data as LineageFlowNode['data'])?.doc;
            if (d?.isBroken) return '#F43F5E';
            if (focusDocId === d?.docId) return '#CCF352';
            if (d?.isLegacyV2) return '#FBBF24';
            return isDark ? '#57534E' : '#A8A29E';
          }}
        />
      </ReactFlow>

      {layouting && (
        <div
          data-export-ignore="true"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--canvas-bg)]/70 backdrop-blur-xs z-20"
        >
          <Loader2 className="animate-spin text-[#CCF352]" size={28} />
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            Calculando roteamento ortogonal ELK...
          </span>
        </div>
      )}

      {/* Barra Flutuante de Controles */}
      <div
        data-export-ignore="true"
        className="absolute bottom-4 left-4 z-20 flex items-center gap-1.5 p-1.5 rounded-2xl sylva-dock bg-[var(--dock-bg)] border border-[var(--border-subtle)] shadow-lg backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => zoomIn({ duration: 200 })}
          className="p-2 rounded-xl hover:bg-[var(--card-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
          title="Aproximar zoom"
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          onClick={() => zoomOut({ duration: 200 })}
          className="p-2 rounded-xl hover:bg-[var(--card-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
          title="Afastar zoom"
        >
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          onClick={() => fitView({ padding: 0.14, duration: 250 })}
          className="p-2 rounded-xl hover:bg-[var(--card-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
          title="Ajustar tudo à tela"
        >
          <Maximize2 size={15} />
        </button>
        <div className="w-px h-5 bg-[var(--border-subtle)]" />
        <button
          type="button"
          onClick={() => setShowLabels((prev) => !prev)}
          className={cn(
            'px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer',
            showLabels
              ? 'bg-[#CCF352] text-[#141312]'
              : 'hover:bg-[var(--card-hover)] text-[var(--text-secondary)]'
          )}
          title="Mostrar ou ocultar contagem nas linhas"
        >
          <Tag size={13} />
          <span>Rótulos</span>
        </button>
        <button
          type="button"
          onClick={handleExportPng}
          disabled={exporting}
          className="px-2.5 py-1.5 rounded-xl hover:bg-[var(--card-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          title="Exportar mapa como imagem PNG"
        >
          {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          <span>PNG</span>
        </button>
      </div>

      <div
        data-export-ignore="true"
        className="absolute bottom-4 right-4 z-20 px-3 py-1.5 rounded-full bg-[var(--dock-bg)]/90 border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)] backdrop-blur-md"
      >
        Clique no card para inspecionar · Duplo clique para focar · Arraste livremente
      </div>
    </div>
  );
}

export function LineageNetworkGraph(props: LineageNetworkGraphProps) {
  return (
    <ReactFlowProvider>
      <LineageNetworkGraphInner {...props} />
    </ReactFlowProvider>
  );
}
