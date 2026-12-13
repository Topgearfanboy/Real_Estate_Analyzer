"use client";

import { useState, useEffect, useRef, useMemo, memo, useCallback } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import type {
  Block,
  BuyBlockData,
  ProjectSettings,
  RefinanceBlockData,
  RenovateBlockData,
  RentBlockData,
  SellBlockData,
  Property,
} from "@/types";
import { BuyBlock } from "@/components/BuyBlock";
import { RenovateBlock } from "@/components/RenovateBlock";
import { RefinanceBlock } from "@/components/RefinanceBlock";
import { RentBlock } from "@/components/RentBlock";
import { SellBlock } from "@/components/SellBlock";
import {
  blockTypeLabels,
  blockTypeColors,
  getBlockDotColor,
} from "@/utils/blockHelpers";
import { MetricCard } from "@/components/shared/MetricCard";
import { ProjectSettingsPanel } from "@/components/BuildPage/ProjectSettingsPanel";
import { useProjectSettings } from "@/hooks/useProjectSettings";
import { useBlockManager } from "@/hooks/useBlockManager";
import { calculateKeyMetrics } from "@/utils/metrics";
import { getPropertyById, saveProperty } from "@/utils/propertyStorage";
import { EmptyState } from "@/components/shared/EmptyState";
import { Alert } from "@/components/shared/Alert";
import { Button } from "@/components/uiComponents/Button";
import { DropdownMenu } from "@/components/uiComponents/DropdownMenu";
import { IconButton } from "@/components/uiComponents/IconButton";

const LineGraph = dynamic(
  () =>
    import("@/components/uiComponents/LineGraph").then((m) => ({
      default: m.LineGraph,
    })),
  { ssr: false },
);
const ChatPanel = dynamic(
  () =>
    import("@/components/shared/ChatPanel").then((m) => ({
      default: m.ChatPanel,
    })),
  { ssr: false },
);

// How long to wait for edits to settle before auto-saving.
const AUTOSAVE_DEBOUNCE_MS = 1000;

interface BlockEditorProps {
  block: Block;
  monthlyPayment: number;
  loanOverlapMonths: number;
  updateBlockData: (id: string, data: Block["data"]) => void;
}

// Memoized wrapper around the block components. Because the onChange
// handler is created with useCallback (block.id and updateBlockData are
// stable), React.memo lets a block skip re-rendering when unrelated page
// state (hover, metrics, etc.) changes.
const BlockEditor = memo(function BlockEditor({
  block,
  monthlyPayment,
  loanOverlapMonths,
  updateBlockData,
}: BlockEditorProps) {
  const handleChange = useCallback(
    (data: Block["data"]) => updateBlockData(block.id, data),
    [block.id, updateBlockData],
  );

  return (
    <>
      {block.type === "buy" && (
        <BuyBlock
          data={block.data as BuyBlockData}
          onChange={handleChange}
        />
      )}
      {block.type === "renovate" && (
        <RenovateBlock
          data={block.data as RenovateBlockData}
          onChange={handleChange}
          monthlyPayment={monthlyPayment}
          loanOverlapMonths={loanOverlapMonths}
        />
      )}
      {block.type === "refinance" && (
        <RefinanceBlock
          data={block.data as RefinanceBlockData}
          onChange={handleChange}
        />
      )}
      {block.type === "rent" && (
        <RentBlock data={block.data as RentBlockData} onChange={handleChange} />
      )}
      {block.type === "sell" && (
        <SellBlock
          data={block.data as SellBlockData}
          onChange={handleChange}
        />
      )}
    </>
  );
});

interface GraphDataPoint {
  date: string;
  investedCapital: number;
  cashOnHand: number;
  equity: number;
  remainingLoanBalance: number;
  monthlyNet: number;
}

export default function BuildProperty() {
  const params = useParams();
  const router = useRouter();
  const propertyId = params.id as string;

  const [property, setProperty] = useState<Property | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);

  const scrollCarousel = (direction: "start" | "end") => {
    requestAnimationFrame(() => {
      if (!carouselRef.current) return;
      carouselRef.current.scrollTo({
        left: direction === "end" ? carouselRef.current.scrollWidth : 0,
        behavior: "smooth",
      });
    });
  };

  const [graphData, setGraphData] = useState<GraphDataPoint[]>([]);
  const [monthlyPayment, setMonthlyPayment] = useState(0);
  const [loanOverlapMonthsMap, setLoanOverlapMonthsMap] = useState<
    Record<number, number>
  >({});
  const {
    selectedYears,
    setSelectedYears,
    cashStrategy,
    setCashStrategy,
    idealCashHoldingBalance,
    setIdealCashHoldingBalance,
    estimatedHomeAppreciationRate,
    setEstimatedHomeAppreciationRate,
    purchaseDate,
    setPurchaseDate,
    getProjectSettings,
  } = useProjectSettings();

  // Create project settings object to pass to useBlockManager. Memoized so
  // its identity is stable across renders unless a setting actually changes.
  const currentProjectSettings = useMemo(
    () => ({
      years: selectedYears,
      cashStrategy,
      idealCashHoldingBalance: parseFloat(idealCashHoldingBalance) || 0,
      estimatedHomeAppreciationRate:
        parseFloat(estimatedHomeAppreciationRate) || 0,
      purchaseDate,
    }),
    [
      selectedYears,
      cashStrategy,
      idealCashHoldingBalance,
      estimatedHomeAppreciationRate,
      purchaseDate,
    ],
  );

  const {
    blocks,
    setBlocks,
    addBlock,
    removeBlock,
    moveBlock,
    updateBlockData,
    hasBuyBlock,
    hasSellBlock,
  } = useBlockManager(
    undefined,
    currentProjectSettings,
    property?.propertyTaxRate,
  );

  // Metrics are computed client-side from the graph data returned by
  // /api/build (previously duplicated by a separate /api/metrics round-trip).
  const metrics = useMemo(() => calculateKeyMetrics(graphData), [graphData]);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  // Set while the initial property load happens so the auto-save effect
  // skips the save that would otherwise fire from the load's state updates.
  const skipNextAutoSaveRef = useRef(false);

  useEffect(() => {
    const loadProperty = async () => {
      try {
        const loaded = await getPropertyById(propertyId);
        if (!loaded) {
          router.push("/");
          return;
        }

        skipNextAutoSaveRef.current = true;
        setProperty(loaded);
        setBlocks(loaded.blocks);
        setSelectedYears(loaded.projectSettings.years);
        setCashStrategy(loaded.projectSettings.cashStrategy);
        setIdealCashHoldingBalance(
          loaded.projectSettings.idealCashHoldingBalance.toString(),
        );
        setEstimatedHomeAppreciationRate(
          loaded.projectSettings.estimatedHomeAppreciationRate.toString(),
        );
        setPurchaseDate(loaded.projectSettings.purchaseDate);
        setSaveError(null);
      } catch (error) {
        if (error instanceof Error && error.message === "Unauthorized") {
          router.push("/login");
        } else {
          console.error("Failed to load property:", error);
          setSaveError("Failed to load property");
        }
      } finally {
        setIsLoading(false);
      }
    };

    loadProperty();
  }, [
    propertyId,
    router,
    setBlocks,
    setSelectedYears,
    setCashStrategy,
    setIdealCashHoldingBalance,
    setEstimatedHomeAppreciationRate,
    setPurchaseDate,
  ]);

  const displayMetrics = useMemo(
    () =>
      hoveredIndex !== null && graphData.length > 0
        ? calculateKeyMetrics(graphData.slice(0, hoveredIndex + 1))
        : metrics,
    [hoveredIndex, graphData, metrics],
  );

  const hoveredTimeLabel =
    hoveredIndex !== null && graphData.length > 0
      ? (() => {
          const months = hoveredIndex + 1;
          const y = Math.floor(months / 12);
          const m = months % 12;
          if (y > 0 && m > 0) return `${y}y ${m}m`;
          if (y > 0) return `${y}y`;
          return `${m}m`;
        })()
      : null;

  // Debounced auto-save: waits for edits to settle before persisting,
  // cancels the pending (or in-flight) save when newer edits arrive, and
  // skips the save triggered by the initial property load.
  useEffect(() => {
    if (!property) return;

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const updatedProperty: Property = {
            ...property,
            blocks,
            projectSettings: currentProjectSettings,
          };
          await saveProperty(updatedProperty, controller.signal);
          setSaveError(null);
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            return; // Superseded by a newer edit
          }
          if (error instanceof Error && error.message === "Unauthorized") {
            router.push("/login");
          } else {
            console.error("Failed to save property:", error);
            setSaveError("Failed to save changes");
          }
        }
      })();
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [blocks, currentProjectSettings, property, router]);

  const handleExport = async () => {
    try {
      const projectSettings = getProjectSettings();
      const response = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blocks, projectSettings }),
      });
      if (!response.ok) {
        throw new Error(
          `Export failed: ${response.status} ${response.statusText}`,
        );
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "financial-analysis.xlsx";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Export failed:", error);
    }
  };

  useEffect(() => {
    const syncBlocks = async () => {
      try {
        const projectSettings: ProjectSettings = {
          years: selectedYears,
          cashStrategy,
          idealCashHoldingBalance: parseFloat(idealCashHoldingBalance) || 0,
          estimatedHomeAppreciationRate:
            parseFloat(estimatedHomeAppreciationRate) || 0,
          purchaseDate,
        };

        const response = await fetch("/api/build", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            blocksJson: JSON.stringify(blocks),
            projectSettings,
          }),
        });
        if (!response.ok) {
          throw new Error(
            `API error: ${response.status} ${response.statusText}`,
          );
        }
        const result = await response.json();

        if (process.env.NEXT_PUBLIC_DEBUG_LOGS === "true") {
          console.log({
            debug: "API_SYNC",
            blocks: blocks.map((b) => ({
              id: b.id,
              type: b.type,
              data: b.data,
            })),
            graphData: {
              length: result.graphData?.length || 0,
              data: result.graphData || [],
              sample: result.graphData?.slice(0, 3) || [],
            },
            monthlyPayment: result.monthlyPayment,
            loanOverlapMonthsMap: result.loanOverlapMonthsMap,
            refinance: result.refinance || null,
            fullResponse: { ...result, debug: undefined },
          });
        }

        // Apply the server-calculated refinance values (remaining loan
        // balance) to the refinance block. The server reports these in an
        // explicit field instead of echoing back mutated blocks.
        const calculatedRefinance:
          | { cost: string; costType: "$" }
          | null
          | undefined = result.refinance;
        if (
          calculatedRefinance &&
          parseFloat(calculatedRefinance.cost) > 0
        ) {
          setBlocks((prevBlocks: Block[]): Block[] => {
            let changed = false;
            const updatedBlocks: Block[] = prevBlocks.map(
              (prevBlock: Block): Block => {
                if (prevBlock.type !== "refinance") return prevBlock;
                const prevData = prevBlock.data as RefinanceBlockData;
                if (
                  prevData.cost !== calculatedRefinance.cost ||
                  prevData.costType !== calculatedRefinance.costType
                ) {
                  changed = true;
                  return {
                    ...prevBlock,
                    data: {
                      ...prevBlock.data,
                      cost: calculatedRefinance.cost,
                      costType: calculatedRefinance.costType,
                    },
                  };
                }
                return prevBlock;
              },
            );
            return changed ? updatedBlocks : prevBlocks;
          });
        }
        if (result.graphData) {
          setGraphData(result.graphData);
        }
        if (result.monthlyPayment !== undefined) {
          setMonthlyPayment(result.monthlyPayment);
        }
        if (result.loanOverlapMonthsMap) {
          setLoanOverlapMonthsMap(result.loanOverlapMonthsMap);
        }
      } catch (error) {
        console.error("Failed to sync blocks:", error);
        if (error instanceof Error) {
          console.error("Error details:", error.message);
        }
      }
    };

    if (blocks.length === 0) return;
    const syncTimer = setTimeout(() => {
      void syncBlocks();
    }, 500);
    return () => clearTimeout(syncTimer);
  }, [
    blocks,
    selectedYears,
    cashStrategy,
    idealCashHoldingBalance,
    estimatedHomeAppreciationRate,
    purchaseDate,
    setBlocks,
  ]);

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="text-text-muted">Loading property...</div>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="p-6">
        <div className="text-text-muted">Property not found</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-65px)]">
      <div className="flex-1 min-w-0 p-6 overflow-y-auto">
        <header className="mb-8 flex items-center justify-between gap-4">
          <div>
            <button
              data-testid="back-to-dashboard"
              onClick={() => router.push("/")}
              className="text-primary hover:text-primary-dark mb-2 flex items-center gap-1 text-sm font-medium"
            >
              ← Back to Dashboard
            </button>
            <h1 className="text-3xl font-bold text-text mb-2">
              {property.name}
            </h1>
            <p className="text-text-muted">
              {[property.zipCode, property.county].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <ProjectSettingsPanel
              idealCashHoldingBalance={idealCashHoldingBalance}
              onCashBalanceChange={setIdealCashHoldingBalance}
              estimatedHomeAppreciationRate={estimatedHomeAppreciationRate}
              onAppreciationRateChange={setEstimatedHomeAppreciationRate}
              purchaseDate={purchaseDate}
              onPurchaseDateChange={setPurchaseDate}
              cashStrategy={cashStrategy}
              onCashStrategyChange={setCashStrategy}
            />
            <Button
              onClick={() => setChatOpen((prev) => !prev)}
              variant={chatOpen ? "primary" : "secondary"}
              title={chatOpen ? "Close AI chat" : "Open AI chat"}
              icon={
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              }
            >
              AI Chat
            </Button>
            <DropdownMenu
              options={[
                {
                  value: "buy",
                  label: "Buy Block",
                  disabled: hasBuyBlock,
                  dotColor: "#3b82f6",
                  dataTestId: "add-buy-block",
                },
                {
                  value: "renovate",
                  label: "Renovate Block",
                  dotColor: "#10b981",
                  dataTestId: "add-renovate-block",
                },
                {
                  value: "refinance",
                  label: "Refinance Block",
                  dotColor: "#8b5cf6",
                  dataTestId: "add-refinance-block",
                },
                {
                  value: "rent",
                  label: "Rent Block",
                  dotColor: "#f59e0b",
                  dataTestId: "add-rent-block",
                },
                {
                  value: "sell",
                  label: "Sell Block",
                  disabled: hasSellBlock,
                  dotColor: "#14b8a6",
                  dataTestId: "add-sell-block",
                },
              ]}
              onSelect={(value) => {
                addBlock(value as Parameters<typeof addBlock>[0]);
                scrollCarousel(value === "buy" ? "start" : "end");
              }}
              isOpen={dropdownOpen}
              onOpenChange={setDropdownOpen}
            >
              <Button
                onClick={() => setDropdownOpen((prev) => !prev)}
                title="Add block"
                data-testid="add-block-button"
                icon={
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 4v16m8-8H4"
                    />
                  </svg>
                }
              >
                Add Block
              </Button>
            </DropdownMenu>
          </div>
        </header>

        {saveError && (
          <Alert className="mb-4" title="Save Error">
            {saveError}
          </Alert>
        )}

        <div
          ref={carouselRef}
          className="flex flex-row gap-4 overflow-x-auto pb-4 items-start"
        >
          {blocks.length === 0 && (
            <EmptyState
              icon={
                <svg
                  className="w-10 h-10 text-text-muted/50"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                  />
                </svg>
              }
              title="No blocks yet"
              description="Start building your real estate analysis by adding blocks above. Add a Buy block to begin."
            />
          )}

          {blocks.map((block, index) => (
            <div
              key={block.id}
              className={`bg-white rounded-xl shadow-sm border border-border border-l-4 ${blockTypeColors[block.type]} min-w-[380px] max-w-[420px] flex-shrink-0`}
            >
              <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-border">
                <h3 className="font-semibold text-text flex items-center gap-2">
                  <span
                    className={`w-3 h-3 rounded-full ${getBlockDotColor(block.type)}`}
                  />
                  {blockTypeLabels[block.type]} Block #{index + 1}
                </h3>
                <div className="flex items-center gap-1">
                  <IconButton
                    onClick={() => moveBlock(index, "up")}
                    disabled={
                      index === 0 ||
                      blocks[index - 1]?.type === "buy" ||
                      block.type === "buy" ||
                      block.type === "sell"
                    }
                    title={
                      block.type === "buy" || block.type === "sell"
                        ? "Fixed position"
                        : "Move left"
                    }
                    label="Move left"
                  >
                    ←
                  </IconButton>
                  <IconButton
                    onClick={() => moveBlock(index, "down")}
                    disabled={
                      index === blocks.length - 1 ||
                      blocks[index + 1]?.type === "sell" ||
                      block.type === "buy" ||
                      block.type === "sell"
                    }
                    title={
                      block.type === "buy" || block.type === "sell"
                        ? "Fixed position"
                        : "Move right"
                    }
                    label="Move right"
                  >
                    →
                  </IconButton>
                  <IconButton
                    onClick={() => removeBlock(block.id)}
                    className="ml-2"
                    variant="danger"
                    title="Delete block"
                    label="Delete block"
                  >
                    ×
                  </IconButton>
                </div>
              </div>

              <div className="p-4">
                <BlockEditor
                  block={block}
                  monthlyPayment={monthlyPayment}
                  loanOverlapMonths={loanOverlapMonthsMap[index] || 0}
                  updateBlockData={updateBlockData}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-4 mt-6 items-stretch">
          <div className="w-80 bg-white rounded-xl shadow-sm border border-border p-4 flex-shrink-0">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-text">Key Metrics</h3>
              {hoveredTimeLabel && (
                <span className="text-xs font-medium text-primary bg-primary/10 px-2 py-1 rounded-full">
                  as of {hoveredTimeLabel}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label="ROI"
                value={displayMetrics.roi}
                format="percentage"
              />
              <MetricCard
                label="Annualized ROI"
                value={displayMetrics.annualizedRoi}
                format="percentage"
              />
              <MetricCard
                label="Cash on Cash Return"
                value={displayMetrics.cashOnCashReturn}
                format="percentage"
              />
              <MetricCard
                label="Cap Rate"
                value={displayMetrics.capRate}
                format="percentage"
              />
              <MetricCard
                label="NOI"
                value={displayMetrics.netOperatingIncome}
                format="currency"
              />
              <MetricCard
                label="Net Present Value"
                value={displayMetrics.netPresentValue}
                format="currency"
              />
              <MetricCard
                label="Time to Pay Off"
                value={metrics.timeToPayOffLoan}
                format="duration"
              />
              <MetricCard
                label="Total Profit"
                value={displayMetrics.totalProfit}
                format="currency"
              />
            </div>
          </div>
          <LineGraph
            data={graphData}
            selectedYears={selectedYears}
            onYearsChange={setSelectedYears}
            onHoverIndexChange={setHoveredIndex}
            onExport={handleExport}
          />
        </div>
      </div>
      <ChatPanel
        isOpen={chatOpen}
        onClose={() => setChatOpen(false)}
        blocks={blocks}
        projectSettings={currentProjectSettings}
        metrics={metrics}
      />
    </div>
  );
}
