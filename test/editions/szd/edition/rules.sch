<?xml version="1.0" encoding="UTF-8"?>
<!-- Project rules of the SZD test edition, written for the tests of the core.
     The phase editing runs after every valid schema result and blocks the
     acceptance with its errors, never with its warnings; the phase review
     runs on request. -->
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt1" defaultPhase="editing">
  <sch:title>SZD test edition: project rules</sch:title>
  <sch:ns prefix="tei" uri="http://www.tei-c.org/ns/1.0"/>

  <sch:phase id="editing">
    <sch:active pattern="page-breaks"/>
    <sch:active pattern="titles"/>
  </sch:phase>
  <sch:phase id="review">
    <sch:active pattern="page-breaks"/>
    <sch:active pattern="titles"/>
    <sch:active pattern="readings"/>
  </sch:phase>

  <sch:pattern id="page-breaks">
    <sch:rule context="tei:pb">
      <sch:let name="expected" value="count(preceding::tei:pb) + 1"/>
      <sch:assert id="pb-n" role="error" test="@n = $expected">The page break should carry n="<sch:value-of select="$expected"/>", the number of its page in the document, and carries "<sch:value-of select="@n"/>".</sch:assert>
    </sch:rule>
  </sch:pattern>

  <sch:pattern id="titles">
    <sch:rule context="tei:titleStmt/tei:title">
      <sch:report id="short-title" role="warning" test="string-length(normalize-space(.)) &lt; 8">The title "<sch:value-of select="normalize-space(.)"/>" is shorter than eight characters, which names a document of the holdings rarely.</sch:report>
    </sch:rule>
  </sch:pattern>

  <sch:pattern id="readings">
    <sch:rule context="tei:p">
      <sch:report id="uncertain-reading" role="warning" test="contains(., '[?]')">The paragraph holds a reading marked as uncertain with [?] in the transcription.</sch:report>
    </sch:rule>
  </sch:pattern>
</sch:schema>
