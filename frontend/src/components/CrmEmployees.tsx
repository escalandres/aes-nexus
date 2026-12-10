import { useState, useMemo, useEffect, type FormEvent } from 'react'
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  Check,
  Download,
  Edit3,
  Eye,
  IdCard,
  Info,
  Lock,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  Upload,
  X,
} from 'lucide-react'
import CountryDropdown, { countries, findCountry } from './CountryDropdown'
import { CountryFlag } from './CountryFlag'
import {
  isEmployeeSystemUser,
  type ContractType,
  type EmployeeRecord,
  type EmployeeStatus,
  type EmployeeSubsidiaryAssignment,
  type PaymentFrequency,
} from '../data/employees'
import {
  DEFAULT_NEW_USER_ROLE_CHANGED_EVENT,
  ROLES_CHANGED_EVENT,
  loadDefaultNewUserRole,
  loadStoredRoleDefinitions,
  type RoleDefinition,
  type RoleKey,
} from '../data/settings'
import { useI18n } from '../i18n/I18nContext'
import {
  validateEbpFieldValue,
  type BankFormatPack,
} from '../data/ebp'
import type {
  DepartmentRecord,
  PhysicalLocationRecord,
  SubsidiaryRecord,
} from './AdministrationSection'
import { buildAndDownloadUtf8Csv } from '../services/csvImportService'
import { useToast } from './Toast'

interface CrmEmployeesProps {
  employees: EmployeeRecord[]
  departments: DepartmentRecord[]
  locations: PhysicalLocationRecord[]
  subsidiaries?: SubsidiaryRecord[]
  installedPacks?: BankFormatPack[]
  onAddEmployee: (employee: EmployeeRecord) => void
  onUpdateEmployee: (employee: EmployeeRecord) => void
  onDeleteEmployee?: (employeeId: string) => void
  onNavigateSettingsRoles?: () => void
  onImportCsv?: () => void
}

const money = (value: number) =>
  new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  }).format(value)

const AVATAR_COLORS: EmployeeRecord['avatarColor'][] = [
  'sage',
  'blue',
  'peach',
  'lilac',
  'amber',
]

export function CrmEmployees({
  employees,
  departments,
  locations,
  subsidiaries = [],
  installedPacks = [],
  onAddEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  onNavigateSettingsRoles,
  onImportCsv,
}: CrmEmployeesProps) {
  const toast = useToast()
  const { t, countryProfile, reportingCurrency } = useI18n()

  // Live role catalog synced with Settings > Roles y permisos
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinition[]>(() =>
    loadStoredRoleDefinitions()
  )
  const [defaultNewUserRole, setDefaultNewUserRole] = useState<RoleKey>(() =>
    loadDefaultNewUserRole(loadStoredRoleDefinitions())
  )

  useEffect(() => {
    const syncRoles = () => {
      const latestRoles = loadStoredRoleDefinitions()
      setRoleDefinitions(latestRoles)
      setDefaultNewUserRole(loadDefaultNewUserRole(latestRoles))
    }
    const syncDefaultRole = () => {
      setDefaultNewUserRole(loadDefaultNewUserRole(loadStoredRoleDefinitions()))
    }
    window.addEventListener(ROLES_CHANGED_EVENT, syncRoles)
    window.addEventListener(DEFAULT_NEW_USER_ROLE_CHANGED_EVENT, syncDefaultRole)
    window.addEventListener('storage', syncRoles)
    return () => {
      window.removeEventListener(ROLES_CHANGED_EVENT, syncRoles)
      window.removeEventListener(DEFAULT_NEW_USER_ROLE_CHANGED_EVENT, syncDefaultRole)
      window.removeEventListener('storage', syncRoles)
    }
  }, [])

  const getRoleDisplayName = (roleId: RoleKey) => {
    if (roleId === 'Administrador') return t('settings.roles.roleLabel.Administrador')
    if (roleId === 'Operaciones') return t('settings.roles.roleLabel.Operaciones')
    if (roleId === 'Ventas') return t('settings.roles.roleLabel.Ventas')
    if (roleId === 'Finanzas') return t('settings.roles.roleLabel.Finanzas')
    return roleDefinitions.find((r) => r.id === roleId)?.name || roleId
  }

  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [countryFilter, setCountryFilter] = useState('Todos')
  const [subsidiaryFilter, setSubsidiaryFilter] = useState('Todos')
  const [departmentFilter, setDepartmentFilter] = useState('Todos')
  const [locationFilter, setLocationFilter] = useState('Todos')
  const [roleFilter, setRoleFilter] = useState('Todos')
  const [statusFilter, setStatusFilter] = useState<'Todos' | EmployeeStatus>('Todos')

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [detailEmployee, setDetailEmployee] = useState<EmployeeRecord | null>(null)
  const [rolePickerEmployee, setRolePickerEmployee] = useState<EmployeeRecord | null>(null)
  const [pickerRequiresAccess, setPickerRequiresAccess] = useState(false)
  const [rolePickerDraft, setRolePickerDraft] = useState<RoleKey[]>([])

  // Form fields
  const [employeeCode, setEmployeeCode] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [roleTitle, setRoleTitle] = useState('')
  const [requiresSystemAccess, setRequiresSystemAccess] = useState(false)
  const [selectedRoles, setSelectedRoles] = useState<RoleKey[]>([])
  const [departmentId, setDepartmentId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [employeeCountry, setEmployeeCountry] = useState('')
  const [primarySubsidiaryId, setPrimarySubsidiaryId] = useState('')
  const [additionalSubsidiaryIds, setAdditionalSubsidiaryIds] = useState<string[]>([])
  const [assignmentReasons, setAssignmentReasons] = useState<Record<string, string>>({})
  const [contractType, setContractType] = useState<ContractType>('Tiempo completo')
  const [hireDate, setHireDate] = useState(() => new Date().toISOString().split('T')[0])
  const [status, setStatus] = useState<EmployeeStatus>('Activo')
  const [rfc, setRfc] = useState('')
  const [curp, setCurp] = useState('')
  const [nss, setNss] = useState('')
  const [baseSalaryMonthly, setBaseSalaryMonthly] = useState('25000')
  const [paymentFrequency, setPaymentFrequency] = useState<PaymentFrequency>('Quincenal')
  const [bankName, setBankName] = useState('BBVA México')
  const [clabe, setClabe] = useState('')
  const [bankPackValues, setBankPackValues] = useState<Record<string, Record<string, string>>>({})
  const [emergencyContact, setEmergencyContact] = useState('')
  const [notes, setNotes] = useState('')

  const subsidiaryById = useMemo(
    () => new Map(subsidiaries.map((sub) => [sub.id, sub])),
    [subsidiaries]
  )

  const locationById = useMemo(
    () => new Map(locations.map((loc) => [loc.id, loc])),
    [locations]
  )

  const getEmployeeCountryFilterEntry = (
    emp: EmployeeRecord
  ): { key: string; label: string; code?: string } => {
    const loc = emp.locationId ? locationById.get(emp.locationId) : undefined
    const primarySub = emp.subsidiaryId ? subsidiaryById.get(emp.subsidiaryId) : undefined
    const raw = (emp.country || loc?.country || primarySub?.country || '').trim()
    if (!raw) {
      return { key: '__unassigned__', label: 'Sin país especificado' }
    }
    const matched = findCountry(raw)
    if (matched) {
      return { key: matched.code, label: matched.name, code: matched.code }
    }
    return { key: raw.toUpperCase(), label: raw }
  }

  const employeeCountryOptions = useMemo(() => {
    const buckets = new Map<string, { key: string; label: string; count: number }>()
    for (const emp of employees) {
      const entry = getEmployeeCountryFilterEntry(emp)
      const existing = buckets.get(entry.key)
      if (existing) {
        existing.count += 1
      } else {
        buckets.set(entry.key, { key: entry.key, label: entry.label, count: 1 })
      }
    }
    if (countryFilter !== 'Todos' && !buckets.has(countryFilter)) {
      const fallbackLabel =
        countryFilter === '__unassigned__'
          ? 'Sin país especificado'
          : findCountry(countryFilter)?.name || countryFilter
      buckets.set(countryFilter, { key: countryFilter, label: fallbackLabel, count: 0 })
    }
    return Array.from(buckets.values()).sort((a, b) => {
      if (a.key === '__unassigned__') return 1
      if (b.key === '__unassigned__') return -1
      return a.label.localeCompare(b.label, 'es')
    })
  }, [employees, countryFilter, locationById, subsidiaryById])

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    countryFilter !== 'Todos' ||
    subsidiaryFilter !== 'Todos' ||
    departmentFilter !== 'Todos' ||
    locationFilter !== 'Todos' ||
    roleFilter !== 'Todos' ||
    statusFilter !== 'Todos'

  const resetFilters = () => {
    setSearchQuery('')
    setCountryFilter('Todos')
    setSubsidiaryFilter('Todos')
    setDepartmentFilter('Todos')
    setLocationFilter('Todos')
    setRoleFilter('Todos')
    setStatusFilter('Todos')
  }

  const getEmpSubsidiarySummary = (emp: EmployeeRecord) => {
    const primarySub = emp.subsidiaryId ? subsidiaryById.get(emp.subsidiaryId) : undefined
    const primaryCode = primarySub?.code || emp.subsidiaryName || ''
    const primaryName = primarySub?.name || emp.subsidiaryName || ''
    const extraMap = new Map<string, string | null>()
    ;(emp.subsidiaryAssignments || []).forEach((a) => {
      if (!a.isPrimary && a.subsidiaryId && a.subsidiaryId !== emp.subsidiaryId) {
        extraMap.set(a.subsidiaryId, a.assignmentReason || null)
      }
    })
    ;(emp.additionalSubsidiaryIds || []).forEach((id) => {
      if (id && id !== emp.subsidiaryId && !extraMap.has(id)) {
        extraMap.set(id, null)
      }
    })
    const extras = Array.from(extraMap.entries()).map(([id, reason]) => ({
      id,
      sub: subsidiaryById.get(id),
      reason,
    }))
    return { primarySub, primaryCode, primaryName, extras }
  }

  const payrollPacks = useMemo(
    () =>
      installedPacks.filter(
        (p) =>
          p.installed &&
          (p.operationType === 'payroll' || p.operationType === 'both') &&
          p.beneficiaryBankSchema.length > 0
      ),
    [installedPacks]
  )

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Activo'),
    [employees]
  )

  const monthlyPayrollEstimate = useMemo(
    () =>
      employees
        .filter((e) => e.status !== 'Inactivo')
        .reduce((sum, e) => sum + e.baseSalaryMonthly, 0),
    [employees]
  )

  const coveredDepartmentsCount = useMemo(() => {
    const set = new Set(employees.filter((e) => e.status !== 'Inactivo').map((e) => e.departmentId))
    return set.size
  }, [employees])

  const validRoleIds = useMemo(
    () => new Set(roleDefinitions.map((r) => r.id)),
    [roleDefinitions]
  )

  const systemUsersCount = useMemo(
    () => employees.filter((e) => isEmployeeSystemUser(e, validRoleIds)).length,
    [employees, validRoleIds]
  )

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    return employees.filter((emp) => {
      const empRoles = (emp.roles || []).filter((id) => validRoleIds.has(id))
      const isUser = isEmployeeSystemUser(emp, validRoleIds)
      const subSummary = getEmpSubsidiarySummary(emp)
      const empLoc = emp.locationId ? locationById.get(emp.locationId) : undefined
      const empCountryEntry = getEmployeeCountryFilterEntry(emp)
      const matchesCountry =
        countryFilter === 'Todos' || empCountryEntry.key === countryFilter
      const matchesSubsidiary =
        subsidiaryFilter === 'Todos'
          ? true
          : subsidiaryFilter === '__unassigned__'
          ? !emp.subsidiaryId && subSummary.extras.length === 0
          : emp.subsidiaryId === subsidiaryFilter ||
            subSummary.extras.some((x) => x.id === subsidiaryFilter)
      const matchesDept = departmentFilter === 'Todos' || emp.departmentId === departmentFilter
      const matchesLoc = locationFilter === 'Todos' || emp.locationId === locationFilter
      const matchesRole =
        roleFilter === 'Todos'
          ? true
          : roleFilter === '__users_only__'
          ? isUser
          : roleFilter === '__no_access__'
          ? !isUser
          : isUser && empRoles.includes(roleFilter)
      const matchesStatus = statusFilter === 'Todos' || emp.status === statusFilter
      const matchesQuery =
        !q ||
        emp.fullName.toLowerCase().includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.roleTitle.toLowerCase().includes(q) ||
        empRoles.some((rId) => getRoleDisplayName(rId).toLowerCase().includes(q)) ||
        emp.email.toLowerCase().includes(q) ||
        (emp.phone && emp.phone.toLowerCase().includes(q)) ||
        emp.departmentName.toLowerCase().includes(q) ||
        emp.locationName.toLowerCase().includes(q) ||
        (empLoc?.city && empLoc.city.toLowerCase().includes(q)) ||
        (empLoc?.state && empLoc.state.toLowerCase().includes(q)) ||
        empCountryEntry.label.toLowerCase().includes(q) ||
        (empCountryEntry.code && empCountryEntry.code.toLowerCase().includes(q)) ||
        subSummary.primaryName.toLowerCase().includes(q) ||
        subSummary.primaryCode.toLowerCase().includes(q) ||
        subSummary.extras.some(
          (x) =>
            (x.sub?.name || '').toLowerCase().includes(q) ||
            (x.sub?.code || '').toLowerCase().includes(q) ||
            (x.reason || '').toLowerCase().includes(q)
        ) ||
        (emp.rfc && emp.rfc.toLowerCase().includes(q)) ||
        (emp.curp && emp.curp.toLowerCase().includes(q)) ||
        (emp.nss && emp.nss.toLowerCase().includes(q))
      return (
        matchesCountry &&
        matchesSubsidiary &&
        matchesDept &&
        matchesLoc &&
        matchesRole &&
        matchesStatus &&
        matchesQuery
      )
    })
  }, [
    employees,
    searchQuery,
    countryFilter,
    subsidiaryFilter,
    departmentFilter,
    locationFilter,
    roleFilter,
    statusFilter,
    roleDefinitions,
    validRoleIds,
    subsidiaryById,
    locationById,
  ])

  const openCreateModal = () => {
    setEditingId(null)
    setConfirmingDelete(false)
    const nextNum = employees.length + 1
    setEmployeeCode(`EMP-${String(nextNum).padStart(3, '0')}`)
    setFullName('')
    setEmail('')
    setPhone('')
    setRoleTitle('')
    setRequiresSystemAccess(false)
    setSelectedRoles([])
    setDepartmentId(departments[0]?.id || '')
    setLocationId(locations[0]?.id || '')
    const defaultSub =
      subsidiaries.find((s) => s.isHolding && s.active) ||
      subsidiaries.find((s) => s.active) ||
      subsidiaries[0]
    setPrimarySubsidiaryId(defaultSub?.id || '')
    setEmployeeCountry(
      findCountry(locations[0]?.country || defaultSub?.country || countryProfile.code)?.code || ''
    )
    setAdditionalSubsidiaryIds([])
    setAssignmentReasons({})
    setContractType('Tiempo completo')
    setHireDate(new Date().toISOString().split('T')[0])
    setStatus('Activo')
    setRfc('')
    setCurp('')
    setNss('')
    setBaseSalaryMonthly('25000')
    setPaymentFrequency('Quincenal')
    setBankName('BBVA México')
    setClabe('')
    setBankPackValues({})
    setEmergencyContact('')
    setNotes('')
    setIsFormOpen(true)
  }

  const openEditModal = (emp: EmployeeRecord) => {
    const empValidRoles = (emp.roles || []).filter((id) => validRoleIds.has(id))
    const empIsUser = isEmployeeSystemUser(emp, validRoleIds)
    const primarySubId = emp.subsidiaryId || ''
    const extraIds = Array.from(
      new Set([
        ...(emp.additionalSubsidiaryIds || []),
        ...(emp.subsidiaryAssignments || [])
          .filter((a) => !a.isPrimary)
          .map((a) => a.subsidiaryId),
      ])
    ).filter((id) => Boolean(id) && id !== primarySubId)
    const reasonMap: Record<string, string> = {}
    ;(emp.subsidiaryAssignments || []).forEach((a) => {
      if (a.subsidiaryId && a.assignmentReason) {
        reasonMap[a.subsidiaryId] = a.assignmentReason
      }
    })

    setEditingId(emp.id)
    setConfirmingDelete(false)
    setEmployeeCode(emp.employeeCode)
    setFullName(emp.fullName)
    setEmail(emp.email)
    setPhone(emp.phone)
    setRoleTitle(emp.roleTitle)
    setRequiresSystemAccess(empIsUser)
    setSelectedRoles(empIsUser ? empValidRoles : [])
    setDepartmentId(emp.departmentId)
    setLocationId(emp.locationId)
    const resolvedEmpCountry =
      emp.country ||
      locationById.get(emp.locationId)?.country ||
      (primarySubId ? subsidiaryById.get(primarySubId)?.country : '') ||
      ''
    setEmployeeCountry(findCountry(resolvedEmpCountry)?.code || resolvedEmpCountry)
    setPrimarySubsidiaryId(primarySubId)
    setAdditionalSubsidiaryIds(extraIds)
    setAssignmentReasons(reasonMap)
    setContractType(emp.contractType)
    setHireDate(emp.hireDate)
    setStatus(emp.status)
    setRfc(emp.rfc || '')
    setCurp(emp.curp || '')
    setNss(emp.nss || '')
    setBaseSalaryMonthly(String(emp.baseSalaryMonthly))
    setPaymentFrequency(emp.paymentFrequency)
    setBankName(emp.bankName || '')
    setClabe(emp.clabe || '')
    setBankPackValues(emp.bankPackValues ? JSON.parse(JSON.stringify(emp.bankPackValues)) : {})
    setEmergencyContact(emp.emergencyContact || '')
    setNotes(emp.notes || '')
    setIsFormOpen(true)
  }

  const handlePrimarySubsidiaryChange = (nextSubId: string) => {
    setPrimarySubsidiaryId(nextSubId)
    if (nextSubId) {
      setAdditionalSubsidiaryIds((prev) => prev.filter((id) => id !== nextSubId))
    }
  }

  const toggleAdditionalSubsidiary = (subId: string) => {
    if (!subId || subId === primarySubsidiaryId) return
    setAdditionalSubsidiaryIds((prev) =>
      prev.includes(subId) ? prev.filter((id) => id !== subId) : [...prev, subId]
    )
  }

  const updateAssignmentReason = (subId: string, reason: string) => {
    setAssignmentReasons((prev) => ({
      ...prev,
      [subId]: reason,
    }))
  }

  const toggleFormRole = (roleId: RoleKey) => {
    setSelectedRoles((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    )
  }

  const openRolePicker = (emp: EmployeeRecord) => {
    const empValidRoles = (emp.roles || []).filter((id) => validRoleIds.has(id))
    const empIsUser = isEmployeeSystemUser(emp, validRoleIds)
    setRolePickerEmployee(emp)
    setPickerRequiresAccess(empIsUser)
    setRolePickerDraft(empIsUser ? empValidRoles : [])
  }

  const togglePickerRole = (roleId: RoleKey) => {
    setRolePickerDraft((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    )
  }

  const handleSaveQuickRoles = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!rolePickerEmployee) return
    if (pickerRequiresAccess && rolePickerDraft.length === 0) {
      toast.warning(
        'Asigna al menos un rol para habilitar al empleado como usuario del sistema, o desmarca la casilla de acceso.',
        'Rol requerido para usuario'
      )
      return
    }
    const finalRoles = pickerRequiresAccess ? [...rolePickerDraft] : []
    const updated: EmployeeRecord = {
      ...rolePickerEmployee,
      hasSystemAccess: pickerRequiresAccess && finalRoles.length > 0,
      roles: finalRoles,
    }
    onUpdateEmployee(updated)
    if (detailEmployee?.id === updated.id) setDetailEmployee(updated)
    const names = finalRoles.map(getRoleDisplayName).join(', ')
    toast.success(
      finalRoles.length > 0
        ? `${updated.fullName} habilitado como usuario con rol(es): ${names}.`
        : `${updated.fullName} quedó registrado solo como empleado (sin acceso al sistema).`,
      finalRoles.length > 0 ? 'Acceso y roles actualizados' : 'Acceso deshabilitado'
    )
    setRolePickerEmployee(null)
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const cleanName = fullName.trim()
    if (!cleanName || !email.trim() || !roleTitle.trim()) {
      toast.warning('Completa nombre, correo y puesto del empleado.', 'Campos obligatorios')
      return
    }
    if (requiresSystemAccess && selectedRoles.length === 0) {
      toast.warning(
        'Si el empleado requiere acceso al sistema, selecciona al menos un rol en el apartado inferior (o desmarca la casilla si solo será empleado).',
        'Rol requerido para usuario'
      )
      return
    }
    const assignedRoles = requiresSystemAccess ? [...selectedRoles] : []
    const hasAccess = requiresSystemAccess && assignedRoles.length > 0

    const salaryNum = Math.max(0, Number(baseSalaryMonthly) || 0)
    const deptObj = departments.find((d) => d.id === departmentId)
    const locObj = locations.find((l) => l.id === locationId)
    const cleanPrimarySubId = primarySubsidiaryId || undefined
    const primarySubObj = cleanPrimarySubId ? subsidiaryById.get(cleanPrimarySubId) : undefined
    const cleanAdditionalSubIds = additionalSubsidiaryIds.filter(
      (id) => Boolean(id) && id !== cleanPrimarySubId
    )
    const normalizedSubAssignments: EmployeeSubsidiaryAssignment[] = []
    if (cleanPrimarySubId) {
      normalizedSubAssignments.push({
        subsidiaryId: cleanPrimarySubId,
        isPrimary: true,
        assignmentReason: assignmentReasons[cleanPrimarySubId]?.trim() || null,
      })
    }
    cleanAdditionalSubIds.forEach((subId) => {
      normalizedSubAssignments.push({
        subsidiaryId: subId,
        isPrimary: false,
        assignmentReason: assignmentReasons[subId]?.trim() || null,
      })
    })
    const initials = cleanName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('')

    if (editingId) {
      const existing = employees.find((item) => item.id === editingId)
      if (!existing) return
      const updated: EmployeeRecord = {
        ...existing,
        employeeCode: employeeCode.trim() || existing.employeeCode,
        fullName: cleanName,
        initials: initials || existing.initials,
        email: email.trim(),
        phone: phone.trim(),
        roleTitle: roleTitle.trim(),
        hasSystemAccess: hasAccess,
        roles: assignedRoles,
        departmentId,
        departmentName: deptObj?.name || existing.departmentName || 'Sin departamento',
        locationId,
        locationName: locObj?.name || existing.locationName || 'Sin ubicación',
        country: employeeCountry.trim() || locObj?.country || primarySubObj?.country || undefined,
        subsidiaryId: cleanPrimarySubId,
        subsidiaryName: primarySubObj?.name || undefined,
        additionalSubsidiaryIds: cleanAdditionalSubIds,
        subsidiaryAssignments: normalizedSubAssignments,
        contractType,
        hireDate,
        status,
        rfc: rfc.trim().toUpperCase() || undefined,
        curp: curp.trim().toUpperCase() || undefined,
        nss: nss.trim() || undefined,
        baseSalaryMonthly: salaryNum,
        paymentFrequency,
        bankName: bankName.trim() || undefined,
        clabe: clabe.trim() || undefined,
        bankPackValues,
        emergencyContact: emergencyContact.trim() || undefined,
        notes: notes.trim() || undefined,
      }
      onUpdateEmployee(updated)
      if (detailEmployee?.id === updated.id) setDetailEmployee(updated)
      toast.success(`Ficha de ${updated.fullName} actualizada.`, 'Empleado actualizado')
    } else {
      const color = AVATAR_COLORS[employees.length % AVATAR_COLORS.length]
      const created: EmployeeRecord = {
        id: `emp_${Date.now()}`,
        employeeCode: employeeCode.trim() || `EMP-${String(employees.length + 1).padStart(3, '0')}`,
        fullName: cleanName,
        initials: initials || 'EM',
        avatarColor: color,
        email: email.trim(),
        phone: phone.trim(),
        roleTitle: roleTitle.trim(),
        hasSystemAccess: hasAccess,
        roles: assignedRoles,
        departmentId,
        departmentName: deptObj?.name || 'General',
        locationId,
        locationName: locObj?.name || 'Sede principal',
        country: employeeCountry.trim() || locObj?.country || primarySubObj?.country || undefined,
        subsidiaryId: cleanPrimarySubId,
        subsidiaryName: primarySubObj?.name || undefined,
        additionalSubsidiaryIds: cleanAdditionalSubIds,
        subsidiaryAssignments: normalizedSubAssignments,
        contractType,
        hireDate,
        status,
        rfc: rfc.trim().toUpperCase() || undefined,
        curp: curp.trim().toUpperCase() || undefined,
        nss: nss.trim() || undefined,
        baseSalaryMonthly: salaryNum,
        paymentFrequency,
        bankName: bankName.trim() || undefined,
        clabe: clabe.trim() || undefined,
        bankPackValues,
        emergencyContact: emergencyContact.trim() || undefined,
        notes: notes.trim() || undefined,
      }
      onAddEmployee(created)
      toast.success(
        `${created.fullName} (${created.employeeCode}) se integró al directorio${
          hasAccess ? ' como usuario del sistema.' : ' como empleado sin acceso.'
        }`,
        'Empleado registrado'
      )
    }
    setIsFormOpen(false)
  }

  const handleQuickStatusChange = (emp: EmployeeRecord, nextStatus: EmployeeStatus) => {
    const updated = { ...emp, status: nextStatus }
    onUpdateEmployee(updated)
    if (detailEmployee?.id === emp.id) setDetailEmployee(updated)
    toast.info(`Estado de ${emp.fullName} cambiado a ${nextStatus}.`, 'Estado actualizado')
  }

  const handleExportCSV = () => {
    if (filteredEmployees.length === 0) {
      toast.warning('No hay empleados visibles para exportar.', 'Sin registros')
      return
    }
    const headers = [
      'CÓDIGO',
      'NOMBRE COMPLETO',
      'PUESTO',
      'ACCESO SISTEMA',
      'ROLES ASIGNADOS',
      'SUBSIDIARIA PRINCIPAL',
      'SUBSIDIARIAS ADICIONALES',
      'DEPARTAMENTO',
      'UBICACIÓN',
      'PAÍS',
      'CORREO',
      'TELÉFONO',
      'CONTRATO',
      'INGRESO',
      countryProfile.taxId.shortLabel.toUpperCase(),
      countryProfile.hr.socialSecurityLabel.toUpperCase(),
      `SUELDO MENSUAL (${reportingCurrency || countryProfile.defaultCurrency})`,
      'FRECUENCIA PAGO',
      'ESTADO',
    ]
    const rows = filteredEmployees.map((emp) => {
      const empIsUser = isEmployeeSystemUser(emp, validRoleIds)
      const subSummary = getEmpSubsidiarySummary(emp)
      const empCountryEntry = getEmployeeCountryFilterEntry(emp)
      const extraLabels = subSummary.extras
        .map((x) => {
          const base = x.sub ? `${x.sub.code} (${x.sub.name})` : x.id
          return x.reason ? `${base}: ${x.reason}` : base
        })
        .join(' | ')
      return [
        emp.employeeCode,
        emp.fullName,
        emp.roleTitle,
        empIsUser ? 'Usuario' : 'Solo empleado',
        empIsUser ? (emp.roles || []).map(getRoleDisplayName).join(' | ') : 'Sin acceso',
        subSummary.primaryName || 'Sin asignar',
        extraLabels || 'Ninguna',
        emp.departmentName,
        emp.locationName,
        empCountryEntry.key === '__unassigned__' ? '' : empCountryEntry.label,
        emp.email,
        emp.phone,
        emp.contractType,
        emp.hireDate,
        emp.rfc || '',
        emp.nss || '',
        emp.baseSalaryMonthly.toFixed(2),
        emp.paymentFrequency,
        emp.status,
      ]
    })
    buildAndDownloadUtf8Csv(
      `directorio_empleados_${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      rows,
      'comma'
    )
    toast.success(`Se exportaron ${filteredEmployees.length} empleados a CSV UTF-8.`, 'Exportación completa')
  }

  const getStatusClass = (empStatus: EmployeeStatus) => {
    if (empStatus === 'Activo') return 'status-activo'
    if (empStatus === 'En licencia') return 'status-prospecto'
    return 'status-inactivo'
  }

  return (
    <div className="crm-employees-container">
      <div className="crm-section-heading">
        <div>
          <div className="panel-kicker">TALENTO Y ORGANIZACIÓN</div>
          <h2>Empleados</h2>
          <p>
            Administra el directorio interno de colaboradores, puestos, sedes asignadas y datos base para nómina.
          </p>
        </div>
        <div className="crm-section-heading-actions">
          {onImportCsv && (
            <button type="button" className="button button-secondary" onClick={onImportCsv}>
              <Upload size={14} /> Importar CSV
            </button>
          )}
          <button type="button" className="button button-secondary" onClick={handleExportCSV}>
            <Download size={14} /> Exportar CSV
          </button>
          <button type="button" className="button button-primary" onClick={openCreateModal}>
            <Plus size={15} /> Nuevo empleado
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="emp-kpi-grid">
        <article className="emp-kpi-card">
          <span className="kpi-icon icon-green">
            <UserCheck size={17} />
          </span>
          <div>
            <strong>{activeEmployees.length}</strong>
            <small>Empleados activos</small>
          </div>
        </article>
        <article className="emp-kpi-card">
          <span className="kpi-icon">
            <Wallet size={17} />
          </span>
          <div>
            <strong>{money(monthlyPayrollEstimate)}</strong>
            <small>Masa salarial mensual base</small>
          </div>
        </article>
        <article className="emp-kpi-card">
          <span className="kpi-icon icon-sand">
            <Building2 size={17} />
          </span>
          <div>
            <strong>{coveredDepartmentsCount} / {departments.length}</strong>
            <small>Departamentos con equipo</small>
          </div>
        </article>
        <article className="emp-kpi-card">
          <span className="kpi-icon icon-lilac">
            <Users size={17} />
          </span>
          <div>
            <strong>{employees.filter((e) => e.status !== 'Activo').length}</strong>
            <small>En licencia o inactivos</small>
          </div>
        </article>
      </div>

      {/* Toolbar */}
      <div className="clients-toolbar emp-toolbar">
        <label className="clients-search">
          <Search size={15} />
          <input
            aria-label="Buscar empleados"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Buscar por nombre, código, puesto, teléfono, ${countryProfile.taxId.shortLabel}, país o departamento...`}
          />
          {searchQuery && (
            <button
              type="button"
              className="clients-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              title="Limpiar búsqueda"
            >
              <X size={13} />
            </button>
          )}
        </label>
        <select
          aria-label="Filtrar por país"
          value={countryFilter}
          onChange={(e) => setCountryFilter(e.target.value)}
        >
          <option value="Todos">Todos los países</option>
          {employeeCountryOptions.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label} ({opt.count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por subsidiaria"
          value={subsidiaryFilter}
          onChange={(e) => setSubsidiaryFilter(e.target.value)}
        >
          <option value="Todos">Todas las subsidiarias</option>
          {subsidiaries.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.code} · {sub.name}
            </option>
          ))}
          <option value="__unassigned__">Sin subsidiaria asignada</option>
        </select>
        <select
          aria-label="Filtrar por departamento"
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
        >
          <option value="Todos">Todos los departamentos</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por ubicación"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
        >
          <option value="Todos">Todas las ubicaciones</option>
          {locations.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {loc.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por acceso o rol"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
        >
          <option value="Todos">Todos (acceso y roles)</option>
          <option value="__users_only__">Solo usuarios del sistema (con rol)</option>
          <option value="__no_access__">Solo empleados (sin acceso)</option>
          {roleDefinitions.map((role) => (
            <option key={role.id} value={role.id}>
              Rol: {getRoleDisplayName(role.id)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'Todos' | EmployeeStatus)}
        >
          <option value="Todos">Todos los estados</option>
          <option value="Activo">Activo</option>
          <option value="En licencia">En licencia</option>
          <option value="Inactivo">Inactivo</option>
        </select>
        {hasActiveFilters && (
          <button
            type="button"
            className="clients-clear-btn"
            onClick={resetFilters}
            title="Restablecer filtros de empleados"
          >
            <RotateCcw size={13} /> Limpiar filtros
          </button>
        )}
      </div>

      <div className="clients-summary">
        <span>
          <strong>{filteredEmployees.length}</strong> de {employees.length} empleados visibles
        </span>
        <span>
          {countryFilter !== 'Todos' ? (
            <>
              País: <strong>{employeeCountryOptions.find((o) => o.key === countryFilter)?.label || countryFilter}</strong> ·{' '}
            </>
          ) : null}
          <strong>{systemUsersCount}</strong> usuario(s) con acceso ·{' '}
          <strong>{employees.length - systemUsersCount}</strong> solo empleado(s) ·{' '}
          {locations.filter((l) => l.active).length} sedes activas
        </span>
      </div>

      {/* Table */}
      <div className="clients-table-wrap">
        <table className="clients-table">
          <thead>
            <tr>
              <th>COLABORADOR</th>
              <th>PUESTO Y ÁREA</th>
              <th>ACCESO Y ROLES</th>
              <th>SEDE Y SUBSIDIARIAS</th>
              <th>COMPENSACIÓN BASE</th>
              <th>ESTADO</th>
              <th style={{ textAlign: 'right' }}>ACCIONES</th>
            </tr>
          </thead>
          <tbody>
            {filteredEmployees.map((emp) => {
              const activeEmpRoles = (emp.roles || []).filter((id) => validRoleIds.has(id))
              const isSystemUser = isEmployeeSystemUser(emp, validRoleIds)
              const subSummary = getEmpSubsidiarySummary(emp)
              const empCountryEntry = getEmployeeCountryFilterEntry(emp)
              const extrasTooltip = subSummary.extras
                .map((x) =>
                  `${x.sub ? `${x.sub.code} · ${x.sub.name}` : x.id}${
                    x.reason ? ` (${x.reason})` : ''
                  }`
                )
                .join('\n')
              return (
              <tr key={emp.id}>
                <td>
                  <div className="company-cell">
                    <div className={`company-avatar ${emp.avatarColor}`}>{emp.initials}</div>
                    <div>
                      <div className="emp-name-row">
                        <strong>{emp.fullName}</strong>
                        <span className="emp-code-pill">{emp.employeeCode}</span>
                      </div>
                      <span>
                        {emp.email} {emp.phone ? `· ${emp.phone}` : ''}
                      </span>
                      {emp.rfc && (
                        <small className="emp-fiscal-sub">
                          {countryProfile.taxId.shortLabel}: {emp.rfc} {emp.nss ? `· ${countryProfile.hr.socialSecurityLabel}: ${emp.nss}` : ''}
                        </small>
                      )}
                    </div>
                  </div>
                </td>
                <td>
                  <div className="emp-role-cell">
                    <strong>{emp.roleTitle}</strong>
                    <span>{emp.departmentName}</span>
                    <small>{emp.contractType}</small>
                  </div>
                </td>
                <td>
                  <div className="emp-roles-table-cell">
                    <div className="emp-roles-inline-list">
                      {!isSystemUser ? (
                        <span className="emp-no-roles-text">
                          <Lock size={11} aria-hidden="true" /> Solo empleado (sin acceso)
                        </span>
                      ) : (
                        <>
                          <small className="emp-user-access-tag">Usuario del sistema</small>
                          <span>
                            {activeEmpRoles.map((rId) => getRoleDisplayName(rId)).join(' · ')}
                          </span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      className="emp-role-selector-trigger"
                      onClick={() => openRolePicker(emp)}
                      aria-label={`Configurar acceso y roles para ${emp.fullName}`}
                    >
                      <ShieldCheck size={12} />{' '}
                      {isSystemUser ? `Roles (${activeEmpRoles.length})` : 'Habilitar acceso'}
                    </button>
                  </div>
                </td>
                <td>
                  <div className="emp-loc-cell">
                    <span className="warehouse-name-cell">
                      <MapPin size={12} /> {emp.locationName}
                      {empCountryEntry.key !== '__unassigned__' && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 6, color: 'inherit', opacity: 0.8 }}>
                          {empCountryEntry.code && (
                            <CountryFlag
                              code={empCountryEntry.code}
                              className="d2-flag-icon"
                              style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 4, width: 13, height: 9 }}
                            />
                          )}
                          {empCountryEntry.label}
                        </span>
                      )}
                    </span>
                    <div className="emp-sub-badges">
                      {subSummary.primaryCode ? (
                        <span
                          className="emp-sub-badge is-primary"
                          title={`Subsidiaria principal (Nómina y fiscal): ${subSummary.primaryName}`}
                        >
                          Principal: {subSummary.primaryCode}
                        </span>
                      ) : (
                        <span className="emp-sub-badge is-muted">Sin subsidiaria</span>
                      )}
                      {subSummary.extras.length > 0 && (
                        <span
                          className="emp-sub-badge is-extra tabular-nums"
                          title={extrasTooltip}
                        >
                          +{subSummary.extras.length}{' '}
                          {subSummary.extras.length === 1 ? 'específica' : 'específicas'}
                        </span>
                      )}
                    </div>
                    <small>
                      <CalendarDays size={10} /> Ingreso: {emp.hireDate}
                    </small>
                  </div>
                </td>
                <td>
                  <div className="emp-salary-cell">
                    <strong>{money(emp.baseSalaryMonthly)} / mes</strong>
                    <small>Pago {emp.paymentFrequency.toLowerCase()}</small>
                  </div>
                </td>
                <td>
                  <span className={`client-status ${getStatusClass(emp.status)}`}>
                    <i />
                    {emp.status}
                  </span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <div className="emp-row-actions">
                    <button
                      type="button"
                      className="button-icon-action"
                      onClick={() => setDetailEmployee(emp)}
                      title="Ver ficha completa del empleado"
                    >
                      <Eye size={12} /> Ficha
                    </button>
                    <button
                      type="button"
                      className="button-icon-action"
                      onClick={() => openEditModal(emp)}
                      title="Editar datos del empleado"
                    >
                      <Edit3 size={12} /> Editar
                    </button>
                  </div>
                </td>
              </tr>
              )
            })}
          </tbody>
        </table>

        {filteredEmployees.length === 0 && (
          <div className="clients-empty">
            <Users size={20} />
            <strong>No encontramos empleados</strong>
            <span>Ajusta los filtros de país, departamento, ubicación o estado, o registra un nuevo colaborador.</span>
            {hasActiveFilters && (
              <button
                type="button"
                className="button button-secondary"
                onClick={resetFilters}
                style={{ marginTop: 6 }}
              >
                <RotateCcw size={13} /> Restablecer filtros
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modal: Create / Edit Employee */}
      {isFormOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsFormOpen(false)
          }}
        >
          <section className="create-modal modal-wide" role="dialog" aria-modal="true">
            <div className="create-modal-heading">
              <div>
                <div className="panel-kicker">DIRECTORIO DE TALENTO</div>
                <h2>{editingId ? 'Editar ficha de empleado' : 'Registrar nuevo empleado'}</h2>
                <p>Asigna puesto, departamento, sede de operación y condiciones base de compensación.</p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Cerrar"
                onClick={() => setIsFormOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="form-grid-3">
                <label className="form-field">
                  <span>Código de empleado *</span>
                  <input
                    required
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="Ej. EMP-008"
                  />
                </label>
                <label className="form-field" style={{ gridColumn: 'span 2' }}>
                  <span>Nombre completo *</span>
                  <input
                    required
                    autoFocus
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Mariana Ortega"
                  />
                </label>
              </div>

              <div className="form-grid">
                <label className="form-field">
                  <span>Correo corporativo *</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@aesnexus.mx"
                  />
                </label>
                <label className="form-field">
                  <span>Teléfono</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="55 0000 0000"
                  />
                </label>
              </div>

              <div className="form-section-divider">Puesto y adscripción</div>
              <div className="form-grid-3">
                <label className="form-field">
                  <span>Puesto / Cargo *</span>
                  <input
                    required
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="Ej. Analista de Compras"
                  />
                </label>
                <label className="form-field">
                  <span>Departamento</span>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Ubicación / Sede</span>
                  <select
                    value={locationId}
                    onChange={(e) => {
                      const nextLocId = e.target.value
                      setLocationId(nextLocId)
                      const nextLoc = locationById.get(nextLocId)
                      if (nextLoc?.country && !employeeCountry) {
                        setEmployeeCountry(findCountry(nextLoc.country)?.code || nextLoc.country)
                      }
                    }}
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.city})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="form-grid">
                <CountryDropdown
                  countries={countries}
                  label="País de operación"
                  value={employeeCountry}
                  onChange={(code) => setEmployeeCountry(code)}
                  placeholder="Según ubicación o subsidiaria"
                />
                {subsidiaries.length > 0 ? (
                  <label className="form-field">
                    <span>Subsidiaria principal (Nómina y registro patronal)</span>
                    <select
                      value={primarySubsidiaryId}
                      onChange={(e) => handlePrimarySubsidiaryChange(e.target.value)}
                    >
                      <option value="">Sin subsidiaria principal asignada</option>
                      {subsidiaries.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.code} · {sub.name}
                          {sub.isHolding ? ' (Matriz)' : ''}
                          {!sub.active ? ' · Inactiva' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div />
                )}
              </div>

              {subsidiaries.length > 0 && (
                <>

                  {subsidiaries.filter((s) => s.id !== primarySubsidiaryId).length > 0 && (
                    <div className="emp-sub-assignments-block">
                      <div className="emp-roles-selector-header">
                        <span>Subsidiarias adicionales (Casos específicos)</span>
                        <div className="emp-roles-selector-meta">
                          <small className="tabular-nums">
                            {additionalSubsidiaryIds.length} adicional(es)
                          </small>
                        </div>
                      </div>
                      <p className="emp-sub-assignments-hint">
                        La nómina y alta fiscal permanecen en la subsidiaria principal; selecciona otras entidades si opera en ellas de forma puntual.
                      </p>
                      <div className="emp-sub-grid">
                        {subsidiaries
                          .filter((sub) => sub.id !== primarySubsidiaryId)
                          .map((sub) => {
                            const checked = additionalSubsidiaryIds.includes(sub.id)
                            return (
                              <div
                                key={sub.id}
                                className={`emp-sub-card ${checked ? 'checked' : ''}`}
                              >
                                <label className="emp-sub-card-check">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleAdditionalSubsidiary(sub.id)}
                                  />
                                  <div className="emp-role-check-copy">
                                    <strong>
                                      {sub.code} · {sub.name}
                                    </strong>
                                    <small>
                                      {sub.country} · {sub.currency}
                                      {!sub.active ? ' · Inactiva' : ''}
                                    </small>
                                  </div>
                                </label>
                                {checked && (
                                  <input
                                    type="text"
                                    className="emp-sub-reason-input"
                                    maxLength={120}
                                    value={assignmentReasons[sub.id] || ''}
                                    onChange={(e) =>
                                      updateAssignmentReason(sub.id, e.target.value)
                                    }
                                    placeholder="Caso específico o motivo (ej. firma legal, cobertura regional)"
                                    aria-label={`Motivo de asignación adicional para ${sub.name}`}
                                  />
                                )}
                              </div>
                            )
                          })}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="form-grid-3">
                <label className="form-field">
                  <span>Tipo de contrato</span>
                  <select
                    value={contractType}
                    onChange={(e) => setContractType(e.target.value as ContractType)}
                  >
                    <option value="Tiempo completo">Tiempo completo</option>
                    <option value="Medio tiempo">Medio tiempo</option>
                    <option value="Por proyecto">Por proyecto</option>
                    <option value="Honorarios">Honorarios</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Fecha de ingreso</span>
                  <input
                    type="date"
                    value={hireDate}
                    onChange={(e) => setHireDate(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  <span>Estado</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EmployeeStatus)}
                  >
                    <option value="Activo">Activo</option>
                    <option value="En licencia">En licencia</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                </label>
              </div>

              <div className={`emp-system-access-panel ${requiresSystemAccess ? 'is-enabled' : ''}`}>
                <div className="emp-system-access-gate">
                  <label className="emp-system-access-check">
                    <input
                      type="checkbox"
                      checked={requiresSystemAccess}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setRequiresSystemAccess(checked)
                        if (!checked) {
                          setSelectedRoles([])
                        }
                      }}
                    />
                    <div className="emp-system-access-copy">
                      <div className="emp-system-access-title-row">
                        <strong>Requiere acceso al sistema (será usuario)</strong>
                        <span
                          className="emp-access-tooltip-wrap"
                          tabIndex={0}
                          aria-label="Información sobre acceso como usuario del sistema"
                        >
                          <Info size={13} aria-hidden="true" />
                          <span className="emp-access-tooltip" role="tooltip">
                            Los colaboradores pueden registrarse únicamente para directorio y nómina. Marca esta opción y asigna al menos un rol para convertirlo en usuario con acceso al sistema.
                          </span>
                        </span>
                      </div>
                      <span>
                        {requiresSystemAccess
                          ? 'Selecciona uno o más roles abajo para habilitar su cuenta de usuario.'
                          : 'Este empleado no tendrá acceso ni sesión de usuario en el sistema.'}
                      </span>
                    </div>
                  </label>
                  <span className={`emp-access-state-tag ${requiresSystemAccess && selectedRoles.length > 0 ? 'is-user' : ''}`}>
                    {requiresSystemAccess && selectedRoles.length > 0
                      ? 'Usuario con acceso'
                      : requiresSystemAccess
                      ? 'Pendiente de asignar rol'
                      : 'Solo empleado'}
                  </span>
                </div>

                {requiresSystemAccess && (
                  <div className="emp-roles-selector-block emp-roles-revealed">
                    <div className="emp-roles-selector-header">
                      <span>Apartado de roles (solo empleados con rol asignado son usuarios)</span>
                      <div className="emp-roles-selector-meta">
                        <small className="tabular-nums">
                          {selectedRoles.length} rol(es) seleccionado(s)
                        </small>
                        {selectedRoles.length === 0 && (
                          <button
                            type="button"
                            className="emp-roles-settings-link"
                            onClick={() => setSelectedRoles([defaultNewUserRole])}
                          >
                            Asignar rol predeterminado ({getRoleDisplayName(defaultNewUserRole)})
                          </button>
                        )}
                        {onNavigateSettingsRoles && (
                          <button
                            type="button"
                            className="emp-roles-settings-link"
                            onClick={() => {
                              setIsFormOpen(false)
                              onNavigateSettingsRoles()
                            }}
                          >
                            Configurar en Settings &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="emp-roles-selector-grid">
                      {roleDefinitions.map((role) => {
                        const checked = selectedRoles.includes(role.id)
                        const isDefault = role.id === defaultNewUserRole
                        return (
                          <label
                            key={role.id}
                            className={`emp-role-check-item ${checked ? 'checked' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleFormRole(role.id)}
                            />
                            <div className="emp-role-check-copy">
                              <div className="emp-role-check-title-row">
                                <strong>{getRoleDisplayName(role.id)}</strong>
                                {isDefault && (
                                  <span className="invite-role-default-badge">Predeterminado</span>
                                )}
                              </div>
                              <small className="tabular-nums">
                                {role.capabilities.length} permisos
                              </small>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="form-section-divider">Datos fiscales y base de nómina</div>
              <div className="form-grid-3">
                <label className="form-field">
                  <span>{countryProfile.taxId.label}</span>
                  <input
                    value={rfc}
                    onChange={(e) => setRfc(e.target.value)}
                    placeholder={countryProfile.taxId.placeholder}
                  />
                </label>
                <label className="form-field">
                  <span>{countryProfile.hr.nationalIdLabel}</span>
                  <input
                    value={curp}
                    onChange={(e) => setCurp(e.target.value)}
                    placeholder={countryProfile.hr.nationalIdPlaceholder}
                  />
                </label>
                <label className="form-field">
                  <span>{countryProfile.hr.socialSecurityLabel}</span>
                  <input
                    value={nss}
                    onChange={(e) => setNss(e.target.value)}
                    placeholder={countryProfile.hr.socialSecurityPlaceholder}
                  />
                </label>
              </div>

              <div className="form-grid-4">
                <label className="form-field">
                  <span>Sueldo mensual bruto ({reportingCurrency || countryProfile.defaultCurrency})</span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={baseSalaryMonthly}
                    onChange={(e) => setBaseSalaryMonthly(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  <span>Periodicidad de pago</span>
                  <select
                    value={paymentFrequency}
                    onChange={(e) => setPaymentFrequency(e.target.value as PaymentFrequency)}
                  >
                    <option value="Quincenal">Quincenal</option>
                    <option value="Semanal">Semanal</option>
                    <option value="Mensual">Mensual</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Banco</span>
                  <input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder={`Ej. ${countryProfile.bank.sampleBanks[0] || 'Banco principal'}`}
                  />
                </label>
                <label className="form-field">
                  <span>{countryProfile.bank.routingLabel}</span>
                  <input
                    value={clabe}
                    onChange={(e) => setClabe(e.target.value)}
                    placeholder={countryProfile.bank.routingPlaceholder}
                  />
                </label>
              </div>

              {payrollPacks.length > 0 && (
                <>
                  <div className="form-section-divider">
                    Campos dinámicos de dispersión bancaria (Packs EBP instalados)
                  </div>
                  <div className="ebp-dynamic-packs-stack">
                    {payrollPacks.map((pack) => {
                      const packVals = bankPackValues[pack.id] || {}
                      return (
                        <div key={pack.id} className="ebp-dynamic-pack-subbox">
                          <div className="ebp-subbox-title">
                            <strong>{pack.name}</strong>
                            <span className="emp-code-pill">{pack.bankName}</span>
                          </div>
                          <div className="form-grid">
                            {pack.beneficiaryBankSchema.map((field) => {
                              const val = packVals[field.key] ?? field.defaultValue ?? ''
                              const err = validateEbpFieldValue(
                                field,
                                val,
                                pack.embeddedCatalogs
                              )
                              const cat = field.catalogRef
                                ? pack.embeddedCatalogs[field.catalogRef]
                                : undefined
                              return (
                                <label key={field.key} className="form-field">
                                  <span>
                                    {field.label} {field.validators.required ? '*' : ''}
                                  </span>
                                  {field.type === 'select_catalog' && cat ? (
                                    <select
                                      value={val}
                                      onChange={(e) =>
                                        setBankPackValues((prev) => ({
                                          ...prev,
                                          [pack.id]: {
                                            ...(prev[pack.id] || {}),
                                            [field.key]: e.target.value,
                                          },
                                        }))
                                      }
                                    >
                                      <option value="">Selecciona opción...</option>
                                      {cat.options.map((opt) => (
                                        <option key={opt.code} value={opt.code}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      value={val}
                                      placeholder={field.placeholder}
                                      onChange={(e) =>
                                        setBankPackValues((prev) => ({
                                          ...prev,
                                          [pack.id]: {
                                            ...(prev[pack.id] || {}),
                                            [field.key]: e.target.value,
                                          },
                                        }))
                                      }
                                    />
                                  )}
                                  {err ? (
                                    <small className="ebp-field-err">{err}</small>
                                  ) : field.helpText ? (
                                    <small className="ebp-field-hint">{field.helpText}</small>
                                  ) : null}
                                </label>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}

              <div className="form-grid">
                <label className="form-field">
                  <span>Contacto de emergencia</span>
                  <input
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Nombre y teléfono"
                  />
                </label>
                <label className="form-field">
                  <span>Notas internas</span>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observaciones de contratación o esquema"
                  />
                </label>
              </div>

              <div
                className={`create-modal-actions ${
                  editingId && onDeleteEmployee ? 'has-delete-action' : ''
                }`}
              >
                {editingId && onDeleteEmployee && (
                  <div className="modal-delete-slot">
                    {!confirmingDelete ? (
                      <button
                        type="button"
                        className="button button-danger-outline"
                        onClick={() => setConfirmingDelete(true)}
                      >
                        <Trash2 size={14} /> Eliminar empleado
                      </button>
                    ) : (
                      <div className="modal-delete-confirm">
                        <span>
                          ¿Eliminar a <strong>{fullName.trim() || 'este empleado'}</strong>?
                        </span>
                        <button
                          type="button"
                          className="button button-danger-solid"
                          onClick={() => {
                            const targetId = editingId
                            onDeleteEmployee(targetId)
                            if (detailEmployee?.id === targetId) setDetailEmployee(null)
                            setIsFormOpen(false)
                            setConfirmingDelete(false)
                          }}
                        >
                          <Trash2 size={13} /> Confirmar
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setConfirmingDelete(false)}
                        >
                          Conservar
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="modal-primary-actions-slot">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setIsFormOpen(false)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="button button-primary">
                    <BadgeCheck size={14} /> {editingId ? 'Guardar cambios' : 'Registrar empleado'}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Modal: Employee Detail Sheet */}
      {detailEmployee && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetailEmployee(null)
          }}
        >
          <section className="create-modal emp-sheet-modal" role="dialog" aria-modal="true" aria-labelledby="emp-sheet-name">
            {/* Header Banner */}
            <header className="emp-sheet-header">
              <div className="emp-sheet-identity">
                <div className={`company-avatar emp-sheet-avatar ${detailEmployee.avatarColor}`}>
                  {detailEmployee.initials}
                </div>
                <div className="emp-sheet-title-block">
                  <div className="emp-sheet-kicker-row">
                    <span className="emp-code-pill">{detailEmployee.employeeCode}</span>
                    <span className={`client-status ${getStatusClass(detailEmployee.status)}`}>
                      <i />
                      {detailEmployee.status}
                    </span>
                    <span className="emp-contract-chip">{detailEmployee.contractType}</span>
                  </div>
                  <h2 id="emp-sheet-name">{detailEmployee.fullName}</h2>
                  <p className="emp-sheet-subtitle">
                    {detailEmployee.roleTitle} · {detailEmployee.departmentName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Cerrar ficha"
                onClick={() => setDetailEmployee(null)}
              >
                <X size={18} />
              </button>
            </header>

            {/* Scrollable Content */}
            <div className="emp-sheet-body">
              {/* Highlight Summary Row */}
              <div className="emp-sheet-highlights">
                <div className="emp-highlight-card accent">
                  <span className="emp-field-label">Compensación mensual bruta</span>
                  <strong className="emp-highlight-money">{money(detailEmployee.baseSalaryMonthly)}</strong>
                  <small>Periodicidad de pago: {detailEmployee.paymentFrequency}</small>
                </div>
                <div className="emp-highlight-card">
                  <span className="emp-field-label">Sede / Ubicación asignada</span>
                  <strong className="emp-highlight-val">
                    <MapPin size={13} /> {detailEmployee.locationName}
                  </strong>
                  <small>
                    <CalendarDays size={11} /> Fecha de ingreso: {detailEmployee.hireDate}
                  </small>
                </div>
              </div>

              {/* Section: Adscripción por Subsidiarias */}
              {(() => {
                const subSummary = getEmpSubsidiarySummary(detailEmployee)
                const primaryAssignment = (detailEmployee.subsidiaryAssignments || []).find(
                  (a) => a.isPrimary && a.subsidiaryId === detailEmployee.subsidiaryId
                )
                return (
                  <div className="emp-sheet-section">
                    <div className="emp-sheet-section-title emp-sheet-section-title-row">
                      <span>
                        <Building2 size={13} /> Adscripción por subsidiarias (Principal + casos específicos)
                      </span>
                      <span className="emp-code-pill tabular-nums">
                        {(subSummary.primaryName ? 1 : 0) + subSummary.extras.length}{' '}
                        {(subSummary.primaryName ? 1 : 0) + subSummary.extras.length === 1
                          ? 'entidad'
                          : 'entidades'}
                      </span>
                    </div>
                    {!subSummary.primaryName && subSummary.extras.length === 0 ? (
                      <p className="emp-no-roles-text" style={{ margin: 0 }}>
                        Sin subsidiaria principal ni asignaciones adicionales registradas.
                      </p>
                    ) : (
                      <div className="emp-sheet-sub-list">
                        {subSummary.primaryName && (
                          <div className="emp-sheet-sub-row is-primary">
                            <div>
                              <strong>
                                {subSummary.primarySub
                                  ? `${subSummary.primarySub.code} · ${subSummary.primarySub.name}`
                                  : subSummary.primaryName}
                              </strong>
                              <span>
                                {primaryAssignment?.assignmentReason || 'Adscripción base de nómina y obligaciones fiscales'}
                              </span>
                            </div>
                            <span className="emp-sheet-sub-badge is-primary">Principal · Nómina</span>
                          </div>
                        )}
                        {subSummary.extras.map((extra) => (
                          <div key={extra.id} className="emp-sheet-sub-row">
                            <div>
                              <strong>
                                {extra.sub
                                  ? `${extra.sub.code} · ${extra.sub.name}`
                                  : `Subsidiaria (${extra.id})`}
                              </strong>
                              <span>
                                {extra.reason || 'Operación inter-subsidiaria para caso específico'}
                              </span>
                            </div>
                            <span className="emp-sheet-sub-badge is-extra">Caso específico</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Section: Acceso al Sistema y Roles */}
              <div className="emp-sheet-section">
                <div className="emp-sheet-section-title emp-sheet-section-title-row">
                  <span>
                    <ShieldCheck size={13} />{' '}
                    {isEmployeeSystemUser(detailEmployee, validRoleIds)
                      ? `Usuario del sistema · Roles asignados (${(detailEmployee.roles || []).filter((id) => validRoleIds.has(id)).length})`
                      : 'Solo empleado (sin acceso al sistema)'}
                  </span>
                  <button
                    type="button"
                    className="emp-role-selector-trigger"
                    onClick={() => openRolePicker(detailEmployee)}
                  >
                    <Edit3 size={11} />{' '}
                    {isEmployeeSystemUser(detailEmployee, validRoleIds)
                      ? 'Gestionar acceso y roles'
                      : 'Habilitar acceso'}
                  </button>
                </div>
                {!isEmployeeSystemUser(detailEmployee, validRoleIds) ? (
                  <p className="emp-no-roles-text" style={{ margin: 0 }}>
                    Este colaborador está registrado únicamente en directorio y nómina; no cuenta con acceso ni rol de usuario asignado.
                  </p>
                ) : (
                  <div className="emp-sheet-roles-list">
                    {(detailEmployee.roles || [])
                      .filter((id) => validRoleIds.has(id))
                      .map((roleId) => {
                        const def = roleDefinitions.find((r) => r.id === roleId)
                        return (
                          <div key={roleId} className="emp-sheet-role-row">
                            <strong>
                              <Check size={12} /> {getRoleDisplayName(roleId)}
                            </strong>
                            <span className="tabular-nums">
                              {def ? `${def.capabilities.length} permisos` : ''}
                            </span>
                          </div>
                        )
                      })}
                  </div>
                )}
              </div>

              {/* Section: Contacto y Emergencia */}
              <div className="emp-sheet-section">
                <div className="emp-sheet-section-title">
                  <Mail size={13} /> Contacto y Emergencia
                </div>
                <div className="emp-sheet-fields-grid cols-3">
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">Correo corporativo</span>
                    <strong className="emp-field-val wrap-anywhere">
                      <Mail size={12} /> {detailEmployee.email}
                    </strong>
                  </div>
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">Teléfono</span>
                    <strong className="emp-field-val">
                      <Phone size={12} /> {detailEmployee.phone || 'No registrado'}
                    </strong>
                  </div>
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">Contacto de emergencia</span>
                    <strong className="emp-field-val">
                      {detailEmployee.emergencyContact || 'No registrado'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Section: Datos Fiscales y Seguridad Social */}
              <div className="emp-sheet-section">
                <div className="emp-sheet-section-title">
                  <IdCard size={13} /> Datos fiscales y seguridad social
                </div>
                <div className="emp-sheet-fields-grid cols-3">
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">{countryProfile.taxId.label}</span>
                    <strong className="emp-field-val mono">
                      {detailEmployee.rfc || 'No registrado'}
                    </strong>
                  </div>
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">{countryProfile.hr.nationalIdShortLabel}</span>
                    <strong className="emp-field-val mono wrap-anywhere">
                      {detailEmployee.curp || 'No registrado'}
                    </strong>
                  </div>
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">{countryProfile.hr.socialSecurityLabel}</span>
                    <strong className="emp-field-val mono">
                      {detailEmployee.nss || 'No registrado'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Section: Datos Bancarios para Dispersión */}
              <div className="emp-sheet-section">
                <div className="emp-sheet-section-title">
                  <Wallet size={13} /> Datos bancarios para dispersión de nómina
                </div>
                <div className="emp-sheet-fields-grid cols-2">
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">Institución bancaria</span>
                    <strong className="emp-field-val">
                      {detailEmployee.bankName || 'No registrada'}
                    </strong>
                  </div>
                  <div className="emp-sheet-field">
                    <span className="emp-field-label">{countryProfile.bank.routingLabel}</span>
                    <strong className="emp-field-val mono wrap-anywhere">
                      {detailEmployee.clabe || 'No registrada'}
                    </strong>
                  </div>
                </div>
                {payrollPacks.length > 0 && (
                  <div className="ebp-sheet-packs-row">
                    {payrollPacks.map((pack) => {
                      const vals = detailEmployee.bankPackValues?.[pack.id] || {}
                      return (
                        <div key={pack.id} className="ebp-sheet-pack-pill">
                          <span className="emp-field-label">{pack.bankName} (EBP)</span>
                          <div className="ebp-mini-kv-list">
                            {pack.beneficiaryBankSchema.map((f) => {
                              const raw = vals[f.key] ?? f.defaultValue ?? '—'
                              const catLabel =
                                f.catalogRef && pack.embeddedCatalogs[f.catalogRef]
                                  ? pack.embeddedCatalogs[f.catalogRef].options.find(
                                      (o) => o.code === raw
                                    )?.label || raw
                                  : raw
                              return (
                                <span key={f.key} className="ebp-mini-kv">
                                  {f.label}: <strong>{catLabel}</strong>
                                </span>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {detailEmployee.notes && (
                <div className="emp-sheet-notes">
                  <span className="emp-field-label">Notas internas</span>
                  <p>{detailEmployee.notes}</p>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <footer className="emp-sheet-footer">
              <div className="emp-sheet-status-actions">
                <span className="emp-status-switch-label">Cambiar estado:</span>
                {(['Activo', 'En licencia', 'Inactivo'] as const)
                  .filter((st) => st !== detailEmployee.status)
                  .map((st) => (
                    <button
                      key={st}
                      type="button"
                      className="button button-secondary emp-status-btn"
                      onClick={() => handleQuickStatusChange(detailEmployee, st)}
                    >
                      {st}
                    </button>
                  ))}
              </div>
              <div className="emp-sheet-primary-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    const target = detailEmployee
                    setDetailEmployee(null)
                    openEditModal(target)
                  }}
                >
                  <Edit3 size={13} /> Editar ficha
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setDetailEmployee(null)}
                >
                  Cerrar
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
      {/* Modal: System Access & Multi-Role Selector */}
      {rolePickerEmployee && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRolePickerEmployee(null)
          }}
        >
          <section
            className="create-modal"
            style={{ maxWidth: '540px' }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="emp-role-picker-title"
          >
            <div className="create-modal-heading">
              <div>
                <div className="panel-kicker">ACCESO AL SISTEMA · ROLES DE USUARIO</div>
                <h2 id="emp-role-picker-title">
                  Acceso de {rolePickerEmployee.fullName}
                </h2>
                <p>
                  {rolePickerEmployee.roleTitle} · Solo los empleados con acceso habilitado y al menos un rol asignado operan como usuarios del sistema.
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setRolePickerEmployee(null)}
                aria-label="Cerrar configuración de acceso y roles"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveQuickRoles}>
              <div className={`emp-system-access-panel ${pickerRequiresAccess ? 'is-enabled' : ''}`}>
                <div className="emp-system-access-gate">
                  <label className="emp-system-access-check">
                    <input
                      type="checkbox"
                      checked={pickerRequiresAccess}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setPickerRequiresAccess(checked)
                        if (!checked) {
                          setRolePickerDraft([])
                        }
                      }}
                    />
                    <div className="emp-system-access-copy">
                      <div className="emp-system-access-title-row">
                        <strong>Este empleado requiere acceso al sistema</strong>
                        <span
                          className="emp-access-tooltip-wrap"
                          tabIndex={0}
                          aria-label="Información sobre acceso como usuario"
                        >
                          <Info size={13} aria-hidden="true" />
                          <span className="emp-access-tooltip" role="tooltip">
                            Marca esta casilla para habilitar el apartado de roles y convertir al empleado en usuario. Si queda desmarcada, se conservará solo como colaborador sin acceso.
                          </span>
                        </span>
                      </div>
                      <span>
                        {pickerRequiresAccess
                          ? 'Elige uno o más roles en el apartado siguiente.'
                          : 'Permanecerá registrado únicamente como empleado (sin usuario ni roles).'}
                      </span>
                    </div>
                  </label>
                </div>

                {pickerRequiresAccess && (
                  <div className="emp-roles-selector-block emp-roles-revealed">
                    <div className="emp-roles-selector-header" style={{ marginBottom: '4px' }}>
                      <span>Catálogo de roles activos (Settings)</span>
                      <div className="emp-roles-selector-meta">
                        <small className="tabular-nums">
                          {rolePickerDraft.length} seleccionado(s)
                        </small>
                        {onNavigateSettingsRoles && (
                          <button
                            type="button"
                            className="emp-roles-settings-link"
                            onClick={() => {
                              setRolePickerEmployee(null)
                              onNavigateSettingsRoles()
                            }}
                          >
                            Configurar en Settings &rarr;
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="emp-roles-selector-grid">
                      {roleDefinitions.map((role) => {
                        const checked = rolePickerDraft.includes(role.id)
                        return (
                          <label
                            key={role.id}
                            className={`emp-role-check-item ${checked ? 'checked' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePickerRole(role.id)}
                            />
                            <div className="emp-role-check-copy">
                              <strong>{getRoleDisplayName(role.id)}</strong>
                              <small className="tabular-nums">
                                {role.capabilities.length} permisos
                              </small>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div
                className="create-modal-actions"
                style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}
              >
                <button
                  type="button"
                  className="button button-ghost button-sm"
                  onClick={() => {
                    setPickerRequiresAccess(false)
                    setRolePickerDraft([])
                  }}
                  disabled={!pickerRequiresAccess && rolePickerDraft.length === 0}
                >
                  Revocar acceso (solo empleado)
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setRolePickerEmployee(null)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="button button-primary">
                    <Check size={14} />{' '}
                    {pickerRequiresAccess ? 'Guardar usuario y roles' : 'Guardar como solo empleado'}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
