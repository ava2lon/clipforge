import type { LucideIcon } from "lucide-react";
import type { Plan } from "./database";

/**
 * Base configuration interface for singular interactive navigation targets.
 */
export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  disabled?: boolean;
  external?: boolean;
  
  // Feature Access & Subscription Entitlement Control Flags
  requiredPlan?: Plan[];          // Restricts visibility to specific billing tiers (e.g., ["Pro", "Agency"])
  requiredRole?: "admin" | "member" | "owner"; // Enforces workspace team role security checks
  isBeta?: boolean;               // Appends a visual badge flag for experimental features (e.g., "AI B-Roll Ingestion")

  // Real-Time UI Context Parameters
  badge?: {
    text: string | number;
    variant: "default" | "secondary" | "destructive" | "success" | "warning";
  };

  // Supports infinite nested tree hierarchies for layered navigation layouts
  children?: NavItem[];
}

/**
 * High-Level Structural Shell used to organize distinct layout blocks 
 * (e.g., "Studio Tools", "Management", "System Options") inside dashboard bars.
 */
export interface NavGroup {
  id: string;                     // Unique identifier tracking section state collapses
  groupTitle: string;             // Display name rendered above item clusters
  items: NavItem[];               // Safe collection array matching NavItem structures
}

/**
 * Global Configuration Shell mapping for complete layout architectures.
 */
export interface DashboardNavigationConfig {
  sidebarPrimary: NavGroup[];
  sidebarSecondary: NavGroup[];
  userProfileDropdown: NavItem[];
}
