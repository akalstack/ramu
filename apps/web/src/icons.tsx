/**
 * The app's icons. Each draws the theme's own picture for that icon when the theme has one, and the built-in icon
 * otherwise. Import icons from here, not from the icon library, so every icon can follow the theme; the shadcn
 * primitives in components/ui keep their own imports. Several names can be one icon (an older and a newer name).
 * To use another icon, add it here and its name to THEMEABLE_ICONS in packages/shared/src/themeIcons.ts.
 */
import {
  AlertTriangle as BaseAlertTriangle,
  AppWindow as BaseAppWindow,
  Archive as BaseArchive,
  ArchiveRestore as BaseArchiveRestore,
  ArrowDown as BaseArrowDown,
  ArrowDownToLine as BaseArrowDownToLine,
  ArrowLeft as BaseArrowLeft,
  ArrowLeftRight as BaseArrowLeftRight,
  ArrowRight as BaseArrowRight,
  ArrowRightLeft as BaseArrowRightLeft,
  ArrowRightToLine as BaseArrowRightToLine,
  ArrowUp as BaseArrowUp,
  ArrowUpRight as BaseArrowUpRight,
  BarChart3 as BaseBarChart3,
  BedDouble as BaseBedDouble,
  Bell as BaseBell,
  BellOff as BaseBellOff,
  BellRing as BaseBellRing,
  Blocks as BaseBlocks,
  Bold as BaseBold,
  BookOpen as BaseBookOpen,
  Bookmark as BaseBookmark,
  BookmarkCheck as BaseBookmarkCheck,
  Bot as BaseBot,
  Box as BaseBox,
  Boxes as BaseBoxes,
  Braces as BaseBraces,
  Brain as BaseBrain,
  Briefcase as BaseBriefcase,
  Bug as BaseBug,
  Calendar as BaseCalendar,
  CalendarClock as BaseCalendarClock,
  CalendarDays as BaseCalendarDays,
  Camera as BaseCamera,
  Car as BaseCar,
  CaseSensitive as BaseCaseSensitive,
  ChartColumn as BaseChartColumn,
  Check as BaseCheck,
  CheckCheck as BaseCheckCheck,
  CheckCircle2 as BaseCheckCircle2,
  ChevronDown as BaseChevronDown,
  ChevronLeft as BaseChevronLeft,
  ChevronRight as BaseChevronRight,
  ChevronUp as BaseChevronUp,
  ChevronsDownUp as BaseChevronsDownUp,
  ChevronsUp as BaseChevronsUp,
  ChevronsUpDown as BaseChevronsUpDown,
  Circle as BaseCircle,
  CircleAlert as BaseCircleAlert,
  CircleCheck as BaseCircleCheck,
  CircleDot as BaseCircleDot,
  CircleHelp as BaseCircleHelp,
  CirclePause as BaseCirclePause,
  CircleSlash as BaseCircleSlash,
  CircleUser as BaseCircleUser,
  CircleX as BaseCircleX,
  Clapperboard as BaseClapperboard,
  ClipboardCopy as BaseClipboardCopy,
  ClipboardPaste as BaseClipboardPaste,
  Clock as BaseClock,
  Clock3 as BaseClock3,
  Cloud as BaseCloud,
  CloudDownload as BaseCloudDownload,
  CloudOff as BaseCloudOff,
  CloudUpload as BaseCloudUpload,
  Code as BaseCode,
  Code2 as BaseCode2,
  Columns2 as BaseColumns2,
  Copy as BaseCopy,
  CopyPlus as BaseCopyPlus,
  CornerDownRight as BaseCornerDownRight,
  Cpu as BaseCpu,
  CreditCard as BaseCreditCard,
  Database as BaseDatabase,
  Download as BaseDownload,
  Ellipsis as BaseEllipsis,
  EllipsisVertical as BaseEllipsisVertical,
  ExternalLink as BaseExternalLink,
  Eye as BaseEye,
  EyeOff as BaseEyeOff,
  FastForward as BaseFastForward,
  File as BaseFile,
  FileArchive as BaseFileArchive,
  FileAudio as BaseFileAudio,
  FileCode as BaseFileCode,
  FileCog as BaseFileCog,
  FileDiff as BaseFileDiff,
  FileImage as BaseFileImage,
  FileKey as BaseFileKey,
  FileLock as BaseFileLock,
  FileMinus2 as BaseFileMinus2,
  FilePenLine as BaseFilePenLine,
  FilePlus as BaseFilePlus,
  FileSearch as BaseFileSearch,
  FileSpreadsheet as BaseFileSpreadsheet,
  FileText as BaseFileText,
  FileType as BaseFileType,
  FileUp as BaseFileUp,
  FileVideo as BaseFileVideo,
  Files as BaseFiles,
  FlaskConical as BaseFlaskConical,
  Folder as BaseFolder,
  FolderClosed as BaseFolderClosed,
  FolderDown as BaseFolderDown,
  FolderGit2 as BaseFolderGit2,
  FolderOpen as BaseFolderOpen,
  FolderPlus as BaseFolderPlus,
  FolderSearch as BaseFolderSearch,
  FolderTree as BaseFolderTree,
  Gauge as BaseGauge,
  GitBranch as BaseGitBranch,
  GitCommitHorizontal as BaseGitCommitHorizontal,
  GitCompareArrows as BaseGitCompareArrows,
  GitFork as BaseGitFork,
  GitMerge as BaseGitMerge,
  GitPullRequest as BaseGitPullRequest,
  GitPullRequestClosed as BaseGitPullRequestClosed,
  GitPullRequestDraft as BaseGitPullRequestDraft,
  Globe as BaseGlobe,
  GripVertical as BaseGripVertical,
  Hand as BaseHand,
  HardDrive as BaseHardDrive,
  Hash as BaseHash,
  Heading as BaseHeading,
  Heart as BaseHeart,
  HeartOff as BaseHeartOff,
  History as BaseHistory,
  Hourglass as BaseHourglass,
  House as BaseHouse,
  Image as BaseImage,
  ImageIcon as BaseImageIcon,
  Inbox as BaseInbox,
  Info as BaseInfo,
  Italic as BaseItalic,
  KeyRound as BaseKeyRound,
  Keyboard as BaseKeyboard,
  Laptop as BaseLaptop,
  Layers as BaseLayers,
  LayoutGrid as BaseLayoutGrid,
  LayoutList as BaseLayoutList,
  Lightbulb as BaseLightbulb,
  Link as BaseLink,
  Link2 as BaseLink2,
  List as BaseList,
  ListCollapse as BaseListCollapse,
  ListEnd as BaseListEnd,
  ListOrdered as BaseListOrdered,
  ListTodo as BaseListTodo,
  ListTree as BaseListTree,
  Loader2 as BaseLoader2,
  LoaderCircle as BaseLoaderCircle,
  Lock as BaseLock,
  LockOpen as BaseLockOpen,
  LogIn as BaseLogIn,
  Mail as BaseMail,
  MapPin as BaseMapPin,
  Maximize2 as BaseMaximize2,
  MemoryStick as BaseMemoryStick,
  Menu as BaseMenu,
  MessageCircle as BaseMessageCircle,
  MessageCircleDashed as BaseMessageCircleDashed,
  MessageCircleQuestion as BaseMessageCircleQuestion,
  MessageSquare as BaseMessageSquare,
  MessageSquareOff as BaseMessageSquareOff,
  MessageSquarePlus as BaseMessageSquarePlus,
  MessageSquareReply as BaseMessageSquareReply,
  MessageSquareShare as BaseMessageSquareShare,
  MessageSquareText as BaseMessageSquareText,
  MessagesSquare as BaseMessagesSquare,
  Mic as BaseMic,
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
  PanelLeft as BasePanelLeft,
  PanelLeftClose as BasePanelLeftClose,
  PanelLeftOpen as BasePanelLeftOpen,
  PanelRight as BasePanelRight,
  PanelRightClose as BasePanelRightClose,
  Paperclip as BasePaperclip,
  Pause as BasePause,
  PenLine as BasePenLine,
  Pencil as BasePencil,
  PencilLine as BasePencilLine,
  Phone as BasePhone,
  PictureInPicture2 as BasePictureInPicture2,
  Pin as BasePin,
  PinOff as BasePinOff,
  Plane as BasePlane,
  Play as BasePlay,
  Plug as BasePlug,
  Plus as BasePlus,
  Presentation as BasePresentation,
  Printer as BasePrinter,
  Puzzle as BasePuzzle,
  QrCode as BaseQrCode,
  Quote as BaseQuote,
  Radar as BaseRadar,
  Receipt as BaseReceipt,
  Redo2 as BaseRedo2,
  RefreshCcw as BaseRefreshCcw,
  RefreshCw as BaseRefreshCw,
  Reply as BaseReply,
  Rewind as BaseRewind,
  Rocket as BaseRocket,
  RotateCcw as BaseRotateCcw,
  RotateCw as BaseRotateCw,
  Route as BaseRoute,
  Rows2 as BaseRows2,
  Scale as BaseScale,
  Scissors as BaseScissors,
  Search as BaseSearch,
  Send as BaseSend,
  Server as BaseServer,
  Settings as BaseSettings,
  Settings2 as BaseSettings2,
  Share2 as BaseShare2,
  ShieldAlert as BaseShieldAlert,
  ShieldCheck as BaseShieldCheck,
  ShieldQuestion as BaseShieldQuestion,
  ShoppingCart as BaseShoppingCart,
  SkipBack as BaseSkipBack,
  SkipForward as BaseSkipForward,
  SlidersHorizontal as BaseSlidersHorizontal,
  Smartphone as BaseSmartphone,
  SmilePlus as BaseSmilePlus,
  Sparkle as BaseSparkle,
  Sparkles as BaseSparkles,
  Square as BaseSquare,
  SquareArrowOutUpRight as BaseSquareArrowOutUpRight,
  SquareChevronRight as BaseSquareChevronRight,
  SquareCode as BaseSquareCode,
  SquarePen as BaseSquarePen,
  SquareTerminal as BaseSquareTerminal,
  Star as BaseStar,
  StarHalf as BaseStarHalf,
  StarOff as BaseStarOff,
  Strikethrough as BaseStrikethrough,
  Sunrise as BaseSunrise,
  Table as BaseTable,
  Tablet as BaseTablet,
  Target as BaseTarget,
  Ticket as BaseTicket,
  TrainFront as BaseTrainFront,
  Trash2 as BaseTrash2,
  TriangleAlert as BaseTriangleAlert,
  Undo2 as BaseUndo2,
  Unplug as BaseUnplug,
  Upload as BaseUpload,
  User as BaseUser,
  UserPlus as BaseUserPlus,
  UserRound as BaseUserRound,
  Users as BaseUsers,
  UsersRound as BaseUsersRound,
  Utensils as BaseUtensils,
  Volume as BaseVolume,
  Volume1 as BaseVolume1,
  Volume2 as BaseVolume2,
  VolumeX as BaseVolumeX,
  WandSparkles as BaseWandSparkles,
  Webhook as BaseWebhook,
  WholeWord as BaseWholeWord,
  Wifi as BaseWifi,
  WifiOff as BaseWifiOff,
  Workflow as BaseWorkflow,
  WrapText as BaseWrapText,
  Wrench as BaseWrench,
  X as BaseX,
  XCircle as BaseXCircle,
  Zap as BaseZap,
} from 'lucide-react'
import { themed } from './theme/ThemedIcon'

export type { LucideIcon } from 'lucide-react'

export const AlertTriangle = themed('TriangleAlert', BaseAlertTriangle)
export const AppWindow = themed('AppWindow', BaseAppWindow)
export const Archive = themed('Archive', BaseArchive)
export const ArchiveRestore = themed('ArchiveRestore', BaseArchiveRestore)
export const ArrowDown = themed('ArrowDown', BaseArrowDown)
export const ArrowDownToLine = themed('ArrowDownToLine', BaseArrowDownToLine)
export const ArrowLeft = themed('ArrowLeft', BaseArrowLeft)
export const ArrowLeftRight = themed('ArrowLeftRight', BaseArrowLeftRight)
export const ArrowRight = themed('ArrowRight', BaseArrowRight)
export const ArrowRightLeft = themed('ArrowRightLeft', BaseArrowRightLeft)
export const ArrowRightToLine = themed('ArrowRightToLine', BaseArrowRightToLine)
export const ArrowUp = themed('ArrowUp', BaseArrowUp)
export const ArrowUpRight = themed('ArrowUpRight', BaseArrowUpRight)
export const BarChart3 = themed('ChartColumn', BaseBarChart3)
export const BedDouble = themed('BedDouble', BaseBedDouble)
export const Bell = themed('Bell', BaseBell)
export const BellOff = themed('BellOff', BaseBellOff)
export const BellRing = themed('BellRing', BaseBellRing)
export const Blocks = themed('Blocks', BaseBlocks)
export const Bold = themed('Bold', BaseBold)
export const BookOpen = themed('BookOpen', BaseBookOpen)
export const Bookmark = themed('Bookmark', BaseBookmark)
export const BookmarkCheck = themed('BookmarkCheck', BaseBookmarkCheck)
export const Bot = themed('Bot', BaseBot)
export const Box = themed('Box', BaseBox)
export const Boxes = themed('Boxes', BaseBoxes)
export const Braces = themed('Braces', BaseBraces)
export const Brain = themed('Brain', BaseBrain)
export const Briefcase = themed('Briefcase', BaseBriefcase)
export const Bug = themed('Bug', BaseBug)
export const Calendar = themed('Calendar', BaseCalendar)
export const CalendarClock = themed('CalendarClock', BaseCalendarClock)
export const CalendarDays = themed('CalendarDays', BaseCalendarDays)
export const Camera = themed('Camera', BaseCamera)
export const Car = themed('Car', BaseCar)
export const CaseSensitive = themed('CaseSensitive', BaseCaseSensitive)
export const ChartColumn = themed('ChartColumn', BaseChartColumn)
export const Check = themed('Check', BaseCheck)
export const CheckCheck = themed('CheckCheck', BaseCheckCheck)
export const CheckCircle2 = themed('CircleCheck', BaseCheckCircle2)
export const ChevronDown = themed('ChevronDown', BaseChevronDown)
export const ChevronLeft = themed('ChevronLeft', BaseChevronLeft)
export const ChevronRight = themed('ChevronRight', BaseChevronRight)
export const ChevronUp = themed('ChevronUp', BaseChevronUp)
export const ChevronsDownUp = themed('ChevronsDownUp', BaseChevronsDownUp)
export const ChevronsUp = themed('ChevronsUp', BaseChevronsUp)
export const ChevronsUpDown = themed('ChevronsUpDown', BaseChevronsUpDown)
export const Circle = themed('Circle', BaseCircle)
export const CircleAlert = themed('CircleAlert', BaseCircleAlert)
export const CircleCheck = themed('CircleCheck', BaseCircleCheck)
export const CircleDot = themed('CircleDot', BaseCircleDot)
export const CircleHelp = themed('CircleHelp', BaseCircleHelp)
export const CirclePause = themed('CirclePause', BaseCirclePause)
export const CircleSlash = themed('CircleSlash', BaseCircleSlash)
export const CircleUser = themed('CircleUser', BaseCircleUser)
export const CircleX = themed('CircleX', BaseCircleX)
export const Clapperboard = themed('Clapperboard', BaseClapperboard)
export const ClipboardCopy = themed('ClipboardCopy', BaseClipboardCopy)
export const ClipboardPaste = themed('ClipboardPaste', BaseClipboardPaste)
export const Clock = themed('Clock', BaseClock)
export const Clock3 = themed('Clock3', BaseClock3)
export const Cloud = themed('Cloud', BaseCloud)
export const CloudDownload = themed('CloudDownload', BaseCloudDownload)
export const CloudOff = themed('CloudOff', BaseCloudOff)
export const CloudUpload = themed('CloudUpload', BaseCloudUpload)
export const Code = themed('Code', BaseCode)
export const Code2 = themed('Code2', BaseCode2)
export const Columns2 = themed('Columns2', BaseColumns2)
export const Copy = themed('Copy', BaseCopy)
export const CopyPlus = themed('CopyPlus', BaseCopyPlus)
export const CornerDownRight = themed('CornerDownRight', BaseCornerDownRight)
export const Cpu = themed('Cpu', BaseCpu)
export const CreditCard = themed('CreditCard', BaseCreditCard)
export const Database = themed('Database', BaseDatabase)
export const Download = themed('Download', BaseDownload)
export const Ellipsis = themed('Ellipsis', BaseEllipsis)
export const EllipsisVertical = themed('EllipsisVertical', BaseEllipsisVertical)
export const ExternalLink = themed('ExternalLink', BaseExternalLink)
export const Eye = themed('Eye', BaseEye)
export const EyeOff = themed('EyeOff', BaseEyeOff)
export const FastForward = themed('FastForward', BaseFastForward)
export const File = themed('File', BaseFile)
export const FileArchive = themed('FileArchive', BaseFileArchive)
export const FileAudio = themed('FileAudio', BaseFileAudio)
export const FileCode = themed('FileCode', BaseFileCode)
export const FileCog = themed('FileCog', BaseFileCog)
export const FileDiff = themed('FileDiff', BaseFileDiff)
export const FileImage = themed('FileImage', BaseFileImage)
export const FileKey = themed('FileKey', BaseFileKey)
export const FileLock = themed('FileLock', BaseFileLock)
export const FileMinus2 = themed('FileMinus2', BaseFileMinus2)
export const FilePenLine = themed('FilePenLine', BaseFilePenLine)
export const FilePlus = themed('FilePlus', BaseFilePlus)
export const FileSearch = themed('FileSearch', BaseFileSearch)
export const FileSpreadsheet = themed('FileSpreadsheet', BaseFileSpreadsheet)
export const FileText = themed('FileText', BaseFileText)
export const FileType = themed('FileType', BaseFileType)
export const FileUp = themed('FileUp', BaseFileUp)
export const FileVideo = themed('FileVideo', BaseFileVideo)
export const Files = themed('Files', BaseFiles)
export const FlaskConical = themed('FlaskConical', BaseFlaskConical)
export const Folder = themed('Folder', BaseFolder)
export const FolderClosed = themed('FolderClosed', BaseFolderClosed)
export const FolderDown = themed('FolderDown', BaseFolderDown)
export const FolderGit2 = themed('FolderGit2', BaseFolderGit2)
export const FolderOpen = themed('FolderOpen', BaseFolderOpen)
export const FolderPlus = themed('FolderPlus', BaseFolderPlus)
export const FolderSearch = themed('FolderSearch', BaseFolderSearch)
export const FolderTree = themed('FolderTree', BaseFolderTree)
export const Gauge = themed('Gauge', BaseGauge)
export const GitBranch = themed('GitBranch', BaseGitBranch)
export const GitCommitHorizontal = themed('GitCommitHorizontal', BaseGitCommitHorizontal)
export const GitCompareArrows = themed('GitCompareArrows', BaseGitCompareArrows)
export const GitFork = themed('GitFork', BaseGitFork)
export const GitMerge = themed('GitMerge', BaseGitMerge)
export const GitPullRequest = themed('GitPullRequest', BaseGitPullRequest)
export const GitPullRequestClosed = themed('GitPullRequestClosed', BaseGitPullRequestClosed)
export const GitPullRequestDraft = themed('GitPullRequestDraft', BaseGitPullRequestDraft)
export const Globe = themed('Globe', BaseGlobe)
export const GripVertical = themed('GripVertical', BaseGripVertical)
export const Hand = themed('Hand', BaseHand)
export const HardDrive = themed('HardDrive', BaseHardDrive)
export const Hash = themed('Hash', BaseHash)
export const Heading = themed('Heading', BaseHeading)
export const Heart = themed('Heart', BaseHeart)
export const HeartOff = themed('HeartOff', BaseHeartOff)
export const History = themed('History', BaseHistory)
export const Hourglass = themed('Hourglass', BaseHourglass)
export const House = themed('House', BaseHouse)
export const Image = themed('Image', BaseImage)
export const ImageIcon = themed('Image', BaseImageIcon)
export const Inbox = themed('Inbox', BaseInbox)
export const Info = themed('Info', BaseInfo)
export const Italic = themed('Italic', BaseItalic)
export const KeyRound = themed('KeyRound', BaseKeyRound)
export const Keyboard = themed('Keyboard', BaseKeyboard)
export const Laptop = themed('Laptop', BaseLaptop)
export const Layers = themed('Layers', BaseLayers)
export const LayoutGrid = themed('LayoutGrid', BaseLayoutGrid)
export const LayoutList = themed('LayoutList', BaseLayoutList)
export const Lightbulb = themed('Lightbulb', BaseLightbulb)
export const Link = themed('Link', BaseLink)
export const Link2 = themed('Link2', BaseLink2)
export const List = themed('List', BaseList)
export const ListCollapse = themed('ListCollapse', BaseListCollapse)
export const ListEnd = themed('ListEnd', BaseListEnd)
export const ListOrdered = themed('ListOrdered', BaseListOrdered)
export const ListTodo = themed('ListTodo', BaseListTodo)
export const ListTree = themed('ListTree', BaseListTree)
export const Loader2 = themed('LoaderCircle', BaseLoader2)
export const LoaderCircle = themed('LoaderCircle', BaseLoaderCircle)
export const Lock = themed('Lock', BaseLock)
export const LockOpen = themed('LockOpen', BaseLockOpen)
export const LogIn = themed('LogIn', BaseLogIn)
export const Mail = themed('Mail', BaseMail)
export const MapPin = themed('MapPin', BaseMapPin)
export const Maximize2 = themed('Maximize2', BaseMaximize2)
export const MemoryStick = themed('MemoryStick', BaseMemoryStick)
export const Menu = themed('Menu', BaseMenu)
export const MessageCircle = themed('MessageCircle', BaseMessageCircle)
export const MessageCircleDashed = themed('MessageCircleDashed', BaseMessageCircleDashed)
export const MessageCircleQuestion = themed('MessageCircleQuestion', BaseMessageCircleQuestion)
export const MessageSquare = themed('MessageSquare', BaseMessageSquare)
export const MessageSquareOff = themed('MessageSquareOff', BaseMessageSquareOff)
export const MessageSquarePlus = themed('MessageSquarePlus', BaseMessageSquarePlus)
export const MessageSquareReply = themed('MessageSquareReply', BaseMessageSquareReply)
export const MessageSquareShare = themed('MessageSquareShare', BaseMessageSquareShare)
export const MessageSquareText = themed('MessageSquareText', BaseMessageSquareText)
export const MessagesSquare = themed('MessagesSquare', BaseMessagesSquare)
export const Mic = themed('Mic', BaseMic)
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
export const PanelLeft = themed('PanelLeft', BasePanelLeft)
export const PanelLeftClose = themed('PanelLeftClose', BasePanelLeftClose)
export const PanelLeftOpen = themed('PanelLeftOpen', BasePanelLeftOpen)
export const PanelRight = themed('PanelRight', BasePanelRight)
export const PanelRightClose = themed('PanelRightClose', BasePanelRightClose)
export const Paperclip = themed('Paperclip', BasePaperclip)
export const Pause = themed('Pause', BasePause)
export const PenLine = themed('PenLine', BasePenLine)
export const Pencil = themed('Pencil', BasePencil)
export const PencilLine = themed('PencilLine', BasePencilLine)
export const Phone = themed('Phone', BasePhone)
export const PictureInPicture2 = themed('PictureInPicture2', BasePictureInPicture2)
export const Pin = themed('Pin', BasePin)
export const PinOff = themed('PinOff', BasePinOff)
export const Plane = themed('Plane', BasePlane)
export const Play = themed('Play', BasePlay)
export const Plug = themed('Plug', BasePlug)
export const Plus = themed('Plus', BasePlus)
export const Presentation = themed('Presentation', BasePresentation)
export const Printer = themed('Printer', BasePrinter)
export const Puzzle = themed('Puzzle', BasePuzzle)
export const QrCode = themed('QrCode', BaseQrCode)
export const Quote = themed('Quote', BaseQuote)
export const Radar = themed('Radar', BaseRadar)
export const Receipt = themed('Receipt', BaseReceipt)
export const Redo2 = themed('Redo2', BaseRedo2)
export const RefreshCcw = themed('RefreshCcw', BaseRefreshCcw)
export const RefreshCw = themed('RefreshCw', BaseRefreshCw)
export const Reply = themed('Reply', BaseReply)
export const Rewind = themed('Rewind', BaseRewind)
export const Rocket = themed('Rocket', BaseRocket)
export const RotateCcw = themed('RotateCcw', BaseRotateCcw)
export const RotateCw = themed('RotateCw', BaseRotateCw)
export const Route = themed('Route', BaseRoute)
export const Rows2 = themed('Rows2', BaseRows2)
export const Scale = themed('Scale', BaseScale)
export const Scissors = themed('Scissors', BaseScissors)
export const Search = themed('Search', BaseSearch)
export const Send = themed('Send', BaseSend)
export const Server = themed('Server', BaseServer)
export const Settings = themed('Settings', BaseSettings)
export const Settings2 = themed('Settings2', BaseSettings2)
export const Share2 = themed('Share2', BaseShare2)
export const ShieldAlert = themed('ShieldAlert', BaseShieldAlert)
export const ShieldCheck = themed('ShieldCheck', BaseShieldCheck)
export const ShieldQuestion = themed('ShieldQuestion', BaseShieldQuestion)
export const ShoppingCart = themed('ShoppingCart', BaseShoppingCart)
export const SkipBack = themed('SkipBack', BaseSkipBack)
export const SkipForward = themed('SkipForward', BaseSkipForward)
export const SlidersHorizontal = themed('SlidersHorizontal', BaseSlidersHorizontal)
export const Smartphone = themed('Smartphone', BaseSmartphone)
export const SmilePlus = themed('SmilePlus', BaseSmilePlus)
export const Sparkle = themed('Sparkle', BaseSparkle)
export const Sparkles = themed('Sparkles', BaseSparkles)
export const Square = themed('Square', BaseSquare)
export const SquareArrowOutUpRight = themed('SquareArrowOutUpRight', BaseSquareArrowOutUpRight)
export const SquareChevronRight = themed('SquareChevronRight', BaseSquareChevronRight)
export const SquareCode = themed('SquareCode', BaseSquareCode)
export const SquarePen = themed('SquarePen', BaseSquarePen)
export const SquareTerminal = themed('SquareTerminal', BaseSquareTerminal)
export const Star = themed('Star', BaseStar)
export const StarHalf = themed('StarHalf', BaseStarHalf)
export const StarOff = themed('StarOff', BaseStarOff)
export const Strikethrough = themed('Strikethrough', BaseStrikethrough)
export const Sunrise = themed('Sunrise', BaseSunrise)
export const Table = themed('Table', BaseTable)
export const Tablet = themed('Tablet', BaseTablet)
export const Target = themed('Target', BaseTarget)
export const Ticket = themed('Ticket', BaseTicket)
export const TrainFront = themed('TrainFront', BaseTrainFront)
export const Trash2 = themed('Trash2', BaseTrash2)
export const TriangleAlert = themed('TriangleAlert', BaseTriangleAlert)
export const Undo2 = themed('Undo2', BaseUndo2)
export const Unplug = themed('Unplug', BaseUnplug)
export const Upload = themed('Upload', BaseUpload)
export const User = themed('User', BaseUser)
export const UserPlus = themed('UserPlus', BaseUserPlus)
export const UserRound = themed('UserRound', BaseUserRound)
export const Users = themed('Users', BaseUsers)
export const UsersRound = themed('UsersRound', BaseUsersRound)
export const Utensils = themed('Utensils', BaseUtensils)
export const Volume = themed('Volume', BaseVolume)
export const Volume1 = themed('Volume1', BaseVolume1)
export const Volume2 = themed('Volume2', BaseVolume2)
export const VolumeX = themed('VolumeX', BaseVolumeX)
export const WandSparkles = themed('WandSparkles', BaseWandSparkles)
export const Webhook = themed('Webhook', BaseWebhook)
export const WholeWord = themed('WholeWord', BaseWholeWord)
export const Wifi = themed('Wifi', BaseWifi)
export const WifiOff = themed('WifiOff', BaseWifiOff)
export const Workflow = themed('Workflow', BaseWorkflow)
export const WrapText = themed('WrapText', BaseWrapText)
export const Wrench = themed('Wrench', BaseWrench)
export const X = themed('X', BaseX)
export const XCircle = themed('CircleX', BaseXCircle)
export const Zap = themed('Zap', BaseZap)
