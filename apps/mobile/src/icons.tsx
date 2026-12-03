/**
 * The phone's icons. Each draws the theme's own picture for that icon when the theme has one, and the built-in icon
 * otherwise, in the theme's icon style. Import icons from here, not from the icon library, so every icon can follow
 * the theme. To use another icon, add it here and its name to THEMEABLE_ICONS in packages/shared/src/themeIcons.ts.
 */
import {
  Activity as BaseActivity,
  AppWindow as BaseAppWindow,
  Archive as BaseArchive,
  ArchiveRestore as BaseArchiveRestore,
  ArrowDown as BaseArrowDown,
  ArrowLeft as BaseArrowLeft,
  ArrowRight as BaseArrowRight,
  ArrowUp as BaseArrowUp,
  ArrowUpRight as BaseArrowUpRight,
  Bell as BaseBell,
  BellRing as BaseBellRing,
  BookOpen as BaseBookOpen,
  BookmarkCheck as BaseBookmarkCheck,
  Bot as BaseBot,
  Box as BaseBox,
  Braces as BaseBraces,
  Brain as BaseBrain,
  Calendar as BaseCalendar,
  CalendarClock as BaseCalendarClock,
  CalendarDays as BaseCalendarDays,
  Camera as BaseCamera,
  CameraOff as BaseCameraOff,
  ChartColumn as BaseChartColumn,
  Check as BaseCheck,
  CheckCheck as BaseCheckCheck,
  ChevronDown as BaseChevronDown,
  ChevronLeft as BaseChevronLeft,
  ChevronRight as BaseChevronRight,
  ChevronUp as BaseChevronUp,
  ChevronsUp as BaseChevronsUp,
  ChevronsUpDown as BaseChevronsUpDown,
  CircleAlert as BaseCircleAlert,
  CircleArrowUp as BaseCircleArrowUp,
  CircleCheck as BaseCircleCheck,
  CircleDot as BaseCircleDot,
  CircleHelp as BaseCircleHelp,
  CirclePause as BaseCirclePause,
  CircleSlash as BaseCircleSlash,
  CircleUser as BaseCircleUser,
  CircleUserRound as BaseCircleUserRound,
  CircleX as BaseCircleX,
  Clapperboard as BaseClapperboard,
  ClipboardPaste as BaseClipboardPaste,
  Clock as BaseClock,
  Clock3 as BaseClock3,
  CloudDownload as BaseCloudDownload,
  CloudOff as BaseCloudOff,
  CloudUpload as BaseCloudUpload,
  Command as BaseCommand,
  Copy as BaseCopy,
  CornerDownLeft as BaseCornerDownLeft,
  CornerDownRight as BaseCornerDownRight,
  Cpu as BaseCpu,
  CreditCard as BaseCreditCard,
  Database as BaseDatabase,
  Download as BaseDownload,
  Ellipsis as BaseEllipsis,
  EllipsisVertical as BaseEllipsisVertical,
  Expand as BaseExpand,
  ExternalLink as BaseExternalLink,
  Eye as BaseEye,
  EyeOff as BaseEyeOff,
  File as BaseFile,
  FileArchive as BaseFileArchive,
  FileAudio as BaseFileAudio,
  FileCode as BaseFileCode,
  FileCode2 as BaseFileCode2,
  FileCog as BaseFileCog,
  FileDiff as BaseFileDiff,
  FileImage as BaseFileImage,
  FileKey as BaseFileKey,
  FileLock as BaseFileLock,
  FilePen as BaseFilePen,
  FileQuestion as BaseFileQuestion,
  FileSpreadsheet as BaseFileSpreadsheet,
  FileText as BaseFileText,
  FileType as BaseFileType,
  FileVideo as BaseFileVideo,
  FileWarning as BaseFileWarning,
  Files as BaseFiles,
  Flag as BaseFlag,
  Folder as BaseFolder,
  FolderGit2 as BaseFolderGit2,
  FolderInput as BaseFolderInput,
  FolderOpen as BaseFolderOpen,
  FolderPlus as BaseFolderPlus,
  FolderSearch as BaseFolderSearch,
  Frame as BaseFrame,
  Gauge as BaseGauge,
  GitBranch as BaseGitBranch,
  GitBranchPlus as BaseGitBranchPlus,
  GitCommitHorizontal as BaseGitCommitHorizontal,
  GitCompareArrows as BaseGitCompareArrows,
  GitFork as BaseGitFork,
  GitMerge as BaseGitMerge,
  GitPullRequest as BaseGitPullRequest,
  GitPullRequestClosed as BaseGitPullRequestClosed,
  GitPullRequestDraft as BaseGitPullRequestDraft,
  Globe as BaseGlobe,
  Grid2X2 as BaseGrid2X2,
  Hand as BaseHand,
  HardDrive as BaseHardDrive,
  Heart as BaseHeart,
  History as BaseHistory,
  Hourglass as BaseHourglass,
  House as BaseHouse,
  IdCard as BaseIdCard,
  Image as BaseImage,
  Inbox as BaseInbox,
  Info as BaseInfo,
  KeyRound as BaseKeyRound,
  Keyboard as BaseKeyboard,
  KeyboardOff as BaseKeyboardOff,
  Laptop as BaseLaptop,
  Layers as BaseLayers,
  LayoutDashboard as BaseLayoutDashboard,
  LayoutList as BaseLayoutList,
  Lightbulb as BaseLightbulb,
  Link2 as BaseLink2,
  ListChecks as BaseListChecks,
  ListCollapse as BaseListCollapse,
  ListOrdered as BaseListOrdered,
  ListPlus as BaseListPlus,
  ListTree as BaseListTree,
  Loader as BaseLoader,
  Lock as BaseLock,
  LockOpen as BaseLockOpen,
  Mail as BaseMail,
  MapPin as BaseMapPin,
  MemoryStick as BaseMemoryStick,
  Menu as BaseMenu,
  MessageCircle as BaseMessageCircle,
  MessageCircleQuestion as BaseMessageCircleQuestion,
  MessageSquare as BaseMessageSquare,
  MessageSquareOff as BaseMessageSquareOff,
  MessageSquarePlus as BaseMessageSquarePlus,
  MessageSquareReply as BaseMessageSquareReply,
  MessagesSquare as BaseMessagesSquare,
  Mic as BaseMic,
  Milestone as BaseMilestone,
  Minimize2 as BaseMinimize2,
  Minus as BaseMinus,
  Monitor as BaseMonitor,
  MonitorCog as BaseMonitorCog,
  MonitorSmartphone as BaseMonitorSmartphone,
  MoreHorizontal as BaseMoreHorizontal,
  MousePointerClick as BaseMousePointerClick,
  Network as BaseNetwork,
  OctagonX as BaseOctagonX,
  Palette as BasePalette,
  PanelRight as BasePanelRight,
  Paperclip as BasePaperclip,
  Pause as BasePause,
  Pencil as BasePencil,
  PencilLine as BasePencilLine,
  Phone as BasePhone,
  Pin as BasePin,
  PinOff as BasePinOff,
  Play as BasePlay,
  Plug as BasePlug,
  Plus as BasePlus,
  Power as BasePower,
  Presentation as BasePresentation,
  Printer as BasePrinter,
  Puzzle as BasePuzzle,
  QrCode as BaseQrCode,
  Quote as BaseQuote,
  Radar as BaseRadar,
  RefreshCcw as BaseRefreshCcw,
  RefreshCcwDot as BaseRefreshCcwDot,
  RefreshCw as BaseRefreshCw,
  Rocket as BaseRocket,
  RotateCcw as BaseRotateCcw,
  RotateCw as BaseRotateCw,
  Scale as BaseScale,
  ScanQrCode as BaseScanQrCode,
  Search as BaseSearch,
  Send as BaseSend,
  Server as BaseServer,
  Settings as BaseSettings,
  Settings2 as BaseSettings2,
  Share as BaseShare,
  Share2 as BaseShare2,
  ShieldAlert as BaseShieldAlert,
  ShieldCheck as BaseShieldCheck,
  ShoppingCart as BaseShoppingCart,
  Shuffle as BaseShuffle,
  SlidersHorizontal as BaseSlidersHorizontal,
  Smartphone as BaseSmartphone,
  SmilePlus as BaseSmilePlus,
  Sparkles as BaseSparkles,
  Square as BaseSquare,
  SquareArrowOutUpRight as BaseSquareArrowOutUpRight,
  SquarePen as BaseSquarePen,
  SquareTerminal as BaseSquareTerminal,
  Star as BaseStar,
  SunMoon as BaseSunMoon,
  Tablet as BaseTablet,
  Tag as BaseTag,
  Target as BaseTarget,
  TerminalSquare as BaseTerminalSquare,
  TextSelect as BaseTextSelect,
  Trash2 as BaseTrash2,
  TriangleAlert as BaseTriangleAlert,
  Undo2 as BaseUndo2,
  Unlink as BaseUnlink,
  Unplug as BaseUnplug,
  Upload as BaseUpload,
  User as BaseUser,
  UserPlus as BaseUserPlus,
  UserRound as BaseUserRound,
  Users as BaseUsers,
  UsersRound as BaseUsersRound,
  WandSparkles as BaseWandSparkles,
  WifiOff as BaseWifiOff,
  Workflow as BaseWorkflow,
  WrapText as BaseWrapText,
  Wrench as BaseWrench,
  X as BaseX,
  Zap as BaseZap,
} from 'lucide-react-native'
import { themed } from './theme/ThemedIcon'

export type { LucideIcon, LucideProps } from 'lucide-react-native'

export const Activity = themed('Activity', BaseActivity)
export const AppWindow = themed('AppWindow', BaseAppWindow)
export const Archive = themed('Archive', BaseArchive)
export const ArchiveRestore = themed('ArchiveRestore', BaseArchiveRestore)
export const ArrowDown = themed('ArrowDown', BaseArrowDown)
export const ArrowLeft = themed('ArrowLeft', BaseArrowLeft)
export const ArrowRight = themed('ArrowRight', BaseArrowRight)
export const ArrowUp = themed('ArrowUp', BaseArrowUp)
export const ArrowUpRight = themed('ArrowUpRight', BaseArrowUpRight)
export const Bell = themed('Bell', BaseBell)
export const BellRing = themed('BellRing', BaseBellRing)
export const BookOpen = themed('BookOpen', BaseBookOpen)
export const BookmarkCheck = themed('BookmarkCheck', BaseBookmarkCheck)
export const Bot = themed('Bot', BaseBot)
export const Box = themed('Box', BaseBox)
export const Braces = themed('Braces', BaseBraces)
export const Brain = themed('Brain', BaseBrain)
export const Calendar = themed('Calendar', BaseCalendar)
export const CalendarClock = themed('CalendarClock', BaseCalendarClock)
export const CalendarDays = themed('CalendarDays', BaseCalendarDays)
export const Camera = themed('Camera', BaseCamera)
export const CameraOff = themed('CameraOff', BaseCameraOff)
export const ChartColumn = themed('ChartColumn', BaseChartColumn)
export const Check = themed('Check', BaseCheck)
export const CheckCheck = themed('CheckCheck', BaseCheckCheck)
export const ChevronDown = themed('ChevronDown', BaseChevronDown)
export const ChevronLeft = themed('ChevronLeft', BaseChevronLeft)
export const ChevronRight = themed('ChevronRight', BaseChevronRight)
export const ChevronUp = themed('ChevronUp', BaseChevronUp)
export const ChevronsUp = themed('ChevronsUp', BaseChevronsUp)
export const ChevronsUpDown = themed('ChevronsUpDown', BaseChevronsUpDown)
export const CircleAlert = themed('CircleAlert', BaseCircleAlert)
export const CircleArrowUp = themed('CircleArrowUp', BaseCircleArrowUp)
export const CircleCheck = themed('CircleCheck', BaseCircleCheck)
export const CircleDot = themed('CircleDot', BaseCircleDot)
export const CircleHelp = themed('CircleHelp', BaseCircleHelp)
export const CirclePause = themed('CirclePause', BaseCirclePause)
export const CircleSlash = themed('CircleSlash', BaseCircleSlash)
export const CircleUser = themed('CircleUser', BaseCircleUser)
export const CircleUserRound = themed('CircleUserRound', BaseCircleUserRound)
export const CircleX = themed('CircleX', BaseCircleX)
export const Clapperboard = themed('Clapperboard', BaseClapperboard)
export const ClipboardPaste = themed('ClipboardPaste', BaseClipboardPaste)
export const Clock = themed('Clock', BaseClock)
export const Clock3 = themed('Clock3', BaseClock3)
export const CloudDownload = themed('CloudDownload', BaseCloudDownload)
export const CloudOff = themed('CloudOff', BaseCloudOff)
export const CloudUpload = themed('CloudUpload', BaseCloudUpload)
export const Command = themed('Command', BaseCommand)
export const Copy = themed('Copy', BaseCopy)
export const CornerDownLeft = themed('CornerDownLeft', BaseCornerDownLeft)
export const CornerDownRight = themed('CornerDownRight', BaseCornerDownRight)
export const Cpu = themed('Cpu', BaseCpu)
export const CreditCard = themed('CreditCard', BaseCreditCard)
export const Database = themed('Database', BaseDatabase)
export const Download = themed('Download', BaseDownload)
export const Ellipsis = themed('Ellipsis', BaseEllipsis)
export const EllipsisVertical = themed('EllipsisVertical', BaseEllipsisVertical)
export const Expand = themed('Expand', BaseExpand)
export const ExternalLink = themed('ExternalLink', BaseExternalLink)
export const Eye = themed('Eye', BaseEye)
export const EyeOff = themed('EyeOff', BaseEyeOff)
export const File = themed('File', BaseFile)
export const FileArchive = themed('FileArchive', BaseFileArchive)
export const FileAudio = themed('FileAudio', BaseFileAudio)
export const FileCode = themed('FileCode', BaseFileCode)
export const FileCode2 = themed('FileCode2', BaseFileCode2)
export const FileCog = themed('FileCog', BaseFileCog)
export const FileDiff = themed('FileDiff', BaseFileDiff)
export const FileImage = themed('FileImage', BaseFileImage)
export const FileKey = themed('FileKey', BaseFileKey)
export const FileLock = themed('FileLock', BaseFileLock)
export const FilePen = themed('FilePen', BaseFilePen)
export const FileQuestion = themed('FileQuestion', BaseFileQuestion)
export const FileSpreadsheet = themed('FileSpreadsheet', BaseFileSpreadsheet)
export const FileText = themed('FileText', BaseFileText)
export const FileType = themed('FileType', BaseFileType)
export const FileVideo = themed('FileVideo', BaseFileVideo)
export const FileWarning = themed('FileWarning', BaseFileWarning)
export const Files = themed('Files', BaseFiles)
export const Flag = themed('Flag', BaseFlag)
export const Folder = themed('Folder', BaseFolder)
export const FolderGit2 = themed('FolderGit2', BaseFolderGit2)
export const FolderInput = themed('FolderInput', BaseFolderInput)
export const FolderOpen = themed('FolderOpen', BaseFolderOpen)
export const FolderPlus = themed('FolderPlus', BaseFolderPlus)
export const FolderSearch = themed('FolderSearch', BaseFolderSearch)
export const Frame = themed('Frame', BaseFrame)
export const Gauge = themed('Gauge', BaseGauge)
export const GitBranch = themed('GitBranch', BaseGitBranch)
export const GitBranchPlus = themed('GitBranchPlus', BaseGitBranchPlus)
export const GitCommitHorizontal = themed('GitCommitHorizontal', BaseGitCommitHorizontal)
export const GitCompareArrows = themed('GitCompareArrows', BaseGitCompareArrows)
export const GitFork = themed('GitFork', BaseGitFork)
export const GitMerge = themed('GitMerge', BaseGitMerge)
export const GitPullRequest = themed('GitPullRequest', BaseGitPullRequest)
export const GitPullRequestClosed = themed('GitPullRequestClosed', BaseGitPullRequestClosed)
export const GitPullRequestDraft = themed('GitPullRequestDraft', BaseGitPullRequestDraft)
export const Globe = themed('Globe', BaseGlobe)
export const Grid2X2 = themed('Grid2X2', BaseGrid2X2)
export const Hand = themed('Hand', BaseHand)
export const HardDrive = themed('HardDrive', BaseHardDrive)
export const Heart = themed('Heart', BaseHeart)
export const History = themed('History', BaseHistory)
export const Hourglass = themed('Hourglass', BaseHourglass)
export const House = themed('House', BaseHouse)
export const IdCard = themed('IdCard', BaseIdCard)
export const Image = themed('Image', BaseImage)
export const Inbox = themed('Inbox', BaseInbox)
export const Info = themed('Info', BaseInfo)
export const KeyRound = themed('KeyRound', BaseKeyRound)
export const Keyboard = themed('Keyboard', BaseKeyboard)
export const KeyboardOff = themed('KeyboardOff', BaseKeyboardOff)
export const Laptop = themed('Laptop', BaseLaptop)
export const Layers = themed('Layers', BaseLayers)
export const LayoutDashboard = themed('LayoutDashboard', BaseLayoutDashboard)
export const LayoutList = themed('LayoutList', BaseLayoutList)
export const Lightbulb = themed('Lightbulb', BaseLightbulb)
export const Link2 = themed('Link2', BaseLink2)
export const ListChecks = themed('ListChecks', BaseListChecks)
export const ListCollapse = themed('ListCollapse', BaseListCollapse)
export const ListOrdered = themed('ListOrdered', BaseListOrdered)
export const ListPlus = themed('ListPlus', BaseListPlus)
export const ListTree = themed('ListTree', BaseListTree)
export const Loader = themed('Loader', BaseLoader)
export const Lock = themed('Lock', BaseLock)
export const LockOpen = themed('LockOpen', BaseLockOpen)
export const Mail = themed('Mail', BaseMail)
export const MapPin = themed('MapPin', BaseMapPin)
export const MemoryStick = themed('MemoryStick', BaseMemoryStick)
export const Menu = themed('Menu', BaseMenu)
export const MessageCircle = themed('MessageCircle', BaseMessageCircle)
export const MessageCircleQuestion = themed('MessageCircleQuestion', BaseMessageCircleQuestion)
export const MessageSquare = themed('MessageSquare', BaseMessageSquare)
export const MessageSquareOff = themed('MessageSquareOff', BaseMessageSquareOff)
export const MessageSquarePlus = themed('MessageSquarePlus', BaseMessageSquarePlus)
export const MessageSquareReply = themed('MessageSquareReply', BaseMessageSquareReply)
export const MessagesSquare = themed('MessagesSquare', BaseMessagesSquare)
export const Mic = themed('Mic', BaseMic)
export const Milestone = themed('Milestone', BaseMilestone)
export const Minimize2 = themed('Minimize2', BaseMinimize2)
export const Minus = themed('Minus', BaseMinus)
export const Monitor = themed('Monitor', BaseMonitor)
export const MonitorCog = themed('MonitorCog', BaseMonitorCog)
export const MonitorSmartphone = themed('MonitorSmartphone', BaseMonitorSmartphone)
export const MoreHorizontal = themed('Ellipsis', BaseMoreHorizontal)
export const MousePointerClick = themed('MousePointerClick', BaseMousePointerClick)
export const Network = themed('Network', BaseNetwork)
export const OctagonX = themed('OctagonX', BaseOctagonX)
export const Palette = themed('Palette', BasePalette)
export const PanelRight = themed('PanelRight', BasePanelRight)
export const Paperclip = themed('Paperclip', BasePaperclip)
export const Pause = themed('Pause', BasePause)
export const Pencil = themed('Pencil', BasePencil)
export const PencilLine = themed('PencilLine', BasePencilLine)
export const Phone = themed('Phone', BasePhone)
export const Pin = themed('Pin', BasePin)
export const PinOff = themed('PinOff', BasePinOff)
export const Play = themed('Play', BasePlay)
export const Plug = themed('Plug', BasePlug)
export const Plus = themed('Plus', BasePlus)
export const Power = themed('Power', BasePower)
export const Presentation = themed('Presentation', BasePresentation)
export const Printer = themed('Printer', BasePrinter)
export const Puzzle = themed('Puzzle', BasePuzzle)
export const QrCode = themed('QrCode', BaseQrCode)
export const Quote = themed('Quote', BaseQuote)
export const Radar = themed('Radar', BaseRadar)
export const RefreshCcw = themed('RefreshCcw', BaseRefreshCcw)
export const RefreshCcwDot = themed('RefreshCcwDot', BaseRefreshCcwDot)
export const RefreshCw = themed('RefreshCw', BaseRefreshCw)
export const Rocket = themed('Rocket', BaseRocket)
export const RotateCcw = themed('RotateCcw', BaseRotateCcw)
export const RotateCw = themed('RotateCw', BaseRotateCw)
export const Scale = themed('Scale', BaseScale)
export const ScanQrCode = themed('ScanQrCode', BaseScanQrCode)
export const Search = themed('Search', BaseSearch)
export const Send = themed('Send', BaseSend)
export const Server = themed('Server', BaseServer)
export const Settings = themed('Settings', BaseSettings)
export const Settings2 = themed('Settings2', BaseSettings2)
export const Share = themed('Share', BaseShare)
export const Share2 = themed('Share2', BaseShare2)
export const ShieldAlert = themed('ShieldAlert', BaseShieldAlert)
export const ShieldCheck = themed('ShieldCheck', BaseShieldCheck)
export const ShoppingCart = themed('ShoppingCart', BaseShoppingCart)
export const Shuffle = themed('Shuffle', BaseShuffle)
export const SlidersHorizontal = themed('SlidersHorizontal', BaseSlidersHorizontal)
export const Smartphone = themed('Smartphone', BaseSmartphone)
export const SmilePlus = themed('SmilePlus', BaseSmilePlus)
export const Sparkles = themed('Sparkles', BaseSparkles)
export const Square = themed('Square', BaseSquare)
export const SquareArrowOutUpRight = themed('SquareArrowOutUpRight', BaseSquareArrowOutUpRight)
export const SquarePen = themed('SquarePen', BaseSquarePen)
export const SquareTerminal = themed('SquareTerminal', BaseSquareTerminal)
export const Star = themed('Star', BaseStar)
export const SunMoon = themed('SunMoon', BaseSunMoon)
export const Tablet = themed('Tablet', BaseTablet)
export const Tag = themed('Tag', BaseTag)
export const Target = themed('Target', BaseTarget)
export const TerminalSquare = themed('SquareTerminal', BaseTerminalSquare)
export const TextSelect = themed('TextSelect', BaseTextSelect)
export const Trash2 = themed('Trash2', BaseTrash2)
export const TriangleAlert = themed('TriangleAlert', BaseTriangleAlert)
export const Undo2 = themed('Undo2', BaseUndo2)
export const Unlink = themed('Unlink', BaseUnlink)
export const Unplug = themed('Unplug', BaseUnplug)
export const Upload = themed('Upload', BaseUpload)
export const User = themed('User', BaseUser)
export const UserPlus = themed('UserPlus', BaseUserPlus)
export const UserRound = themed('UserRound', BaseUserRound)
export const Users = themed('Users', BaseUsers)
export const UsersRound = themed('UsersRound', BaseUsersRound)
export const WandSparkles = themed('WandSparkles', BaseWandSparkles)
export const WifiOff = themed('WifiOff', BaseWifiOff)
export const Workflow = themed('Workflow', BaseWorkflow)
export const WrapText = themed('WrapText', BaseWrapText)
export const Wrench = themed('Wrench', BaseWrench)
export const X = themed('X', BaseX)
export const Zap = themed('Zap', BaseZap)
