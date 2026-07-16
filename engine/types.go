package engine

// Verdict is the hard launch decision.
const (
	VerdictShip     = "SHIP"
	VerdictFix      = "FIX"
	VerdictEscalate = "ESCALATE"
)

// Severity levels for checks.
const (
	SeverityCritical = "Critical"
	SeverityHigh     = "High"
	SeverityMedium   = "Medium"
	SeverityLow      = "Low"
)

// StudyBrief is the full study launch intake (Layer A input).
type StudyBrief struct {
	// A. Study basics
	StudyName        string `json:"studyName"`
	Goal             string `json:"goal"`
	StudyType        string `json:"studyType"`        // interview|survey|usability|diary|other
	DeadlinePressure string `json:"deadlinePressure"` // none|this_week|tomorrow|already_late

	// B. Audience
	AudienceDefinition string `json:"audienceDefinition"`
	SegmentSource      string `json:"segmentSource"` // existing_panel|crm_list|external_panel|anyone|mixed
	ReachableN         *int   `json:"reachableN"`    // nil = missing
	CriteriaCount      int    `json:"criteriaCount"` // 0–10

	// C. Contact & panel safety
	CoolDown       string `json:"coolDown"`       // yes|no|not_sure|no_policy
	RecentContact  string `json:"recentContact"`  // no|some|many|unknown
	OptOutClear    bool   `json:"optOutClear"`

	// D. Legal / consent
	ConsentReady    string  `json:"consentReady"` // yes|no|not_sure
	PIIOrRecording  bool    `json:"piiOrRecording"`
	IncentiveType   string  `json:"incentiveType"` // none|gift_card|product_credit|cash|swag|other
	IncentiveAmount float64 `json:"incentiveAmount"`
	SessionMinutes  int     `json:"sessionMinutes"`

	// E. Ops & ownership
	RequesterRole  string `json:"requesterRole"` // researcher|pm|designer|eng|other
	ReOpsNotified  bool   `json:"reopsNotified"`
	HasTraining    string `json:"hasTraining"` // yes|no|not_sure
	AIOnPIIData    string `json:"aiOnPiiData"` // yes|no|not_sure

	// F. Sample plan
	TargetCompletes int  `json:"targetCompletes"`
	ScreenerPlanned bool `json:"screenerPlanned"`
	NoShowBuffer    bool `json:"noShowBuffer"`
}

// Check is one deterministic launch guard evaluation.
type Check struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Category  string  `json:"category"`
	Severity  string  `json:"severity"`
	Pass      bool    `json:"pass"`
	Reason    string  `json:"reason"`
	Fix       string  `json:"fix"`
	Impact    string  `json:"impact"`
	Weight    float64 `json:"weight"`
	Effort    string  `json:"effort"`    // S|M|L
	OwnerHint string  `json:"ownerHint"` // PM|ReOps|Legal|IT
}

// ThinkingStep is progressive analyze UI copy from the engine.
type ThinkingStep struct {
	Label   string `json:"label"`
	Detail  string `json:"detail"`
	MsDelay int    `json:"msDelay"`
}

// ReopsBrief is copy-ready ReOps / Slack packet text.
type ReopsBrief struct {
	Slack string `json:"slack"`
	MD    string `json:"markdown"`
}

// ImpactEstimates are honest, formula-driven (no fake enterprise $).
type ImpactEstimates struct {
	ChecksPassed           int     `json:"checksPassed"`
	ChecksFailed           int     `json:"checksFailed"`
	RiskScore              int     `json:"riskScore"`
	EstReOpsMinutesIfShip  int     `json:"estReopsMinutesIfShip"`  // estimate if SHIP vs firefight
	EstIncentiveAtRiskUSD  float64 `json:"estIncentiveAtRiskUsd"`  // target × amount when risky launch
	Label                  string  `json:"label"`                  // "estimates · not guarantees"
}

// Report is full Layer A output.
type Report struct {
	Brief           StudyBrief         `json:"brief"`
	Checks          []Check            `json:"checks"`
	FailedChecks    []Check            `json:"failedChecks"`
	Verdict         string             `json:"verdict"`
	RiskScore       int                `json:"riskScore"`
	Confidence      float64            `json:"confidence"`
	TopReasons      []string           `json:"topReasons"`
	Thinking        []ThinkingStep     `json:"thinking"`
	ReopsBrief      ReopsBrief         `json:"reopsBrief"`
	Impact          ImpactEstimates    `json:"impact"`
	AssistantFAQ    map[string]string  `json:"assistantFaq"`
	AnalyzedAt      string             `json:"analyzedAt"`
}
