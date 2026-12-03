package protocol

// JSON shapes of the v1 API. Field names match packages/agent-protocol/src/types.ts exactly.

type DockerHealth struct {
	Installed bool   `json:"installed"`
	Running   bool   `json:"running"`
	Version   string `json:"version,omitempty"`
}

type Health struct {
	Version       string       `json:"version"`
	Features      []string     `json:"features"`
	UptimeSeconds int64        `json:"uptimeSeconds"`
	Docker        DockerHealth `json:"docker"`
	// Machine is what the host is: the panel shows it for own servers, which have no UpCloud record.
	Machine *Machine `json:"machine,omitempty"`
}

// Machine is the host's own facts. IP is the first non-loopback, non-Docker global IPv4, omitted
// when there is none.
type Machine struct {
	Hostname    string `json:"hostname"`
	OS          string `json:"os"`
	Cores       int    `json:"cores"`
	MemoryBytes int64  `json:"memoryBytes"`
	IP          string `json:"ip,omitempty"`
}

type Stats struct {
	CPU struct {
		Percent int `json:"percent"`
		Cores   int `json:"cores"`
	} `json:"cpu"`
	Memory  UsedTotal `json:"memory"`
	Disk    UsedTotal `json:"disk"`
	Network struct {
		OutBytesMonth int64 `json:"outBytesMonth"`
	} `json:"network"`
	History struct {
		CPU    []int `json:"cpu"`
		Memory []int `json:"memory"`
	} `json:"history"`
}

type UsedTotal struct {
	UsedBytes  int64 `json:"usedBytes"`
	TotalBytes int64 `json:"totalBytes"`
}

type Port struct {
	Host      int    `json:"host"`
	Container int    `json:"container"`
	Protocol  string `json:"protocol"`
}

type Container struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Image        string  `json:"image"`
	State        string  `json:"state"`
	Status       string  `json:"status"`
	Ports        []Port  `json:"ports"`
	CPUPercent   float64 `json:"cpuPercent"`
	MemoryBytes  int64   `json:"memoryBytes"`
	RestartCount int     `json:"restartCount"`
	App          string  `json:"app,omitempty"`
	// Protected marks a container the panel may not stop, restart or remove (see api.isProtected).
	Protected bool `json:"protected,omitempty"`
	// Labels are Docker's labels, kept for the protection check; never sent to the platform.
	Labels map[string]string `json:"-"`
}

type PortMapping struct {
	Host      int `json:"host"`
	Container int `json:"container"`
}

type RunContainerInput struct {
	Image string            `json:"image"`
	Name  string            `json:"name,omitempty"`
	Ports []PortMapping     `json:"ports"`
	Env   map[string]string `json:"env"`
}

type EnrolRequest struct {
	Token   string `json:"token"`
	CertPEM string `json:"certPem"`
	Version string `json:"version"`
}

type EnrolResponse struct {
	ServerUUID string   `json:"serverUuid"`
	PublicKeys []string `json:"publicKeys"`
	RelayURL   string   `json:"relayUrl,omitempty"`
}

type ErrorBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}
