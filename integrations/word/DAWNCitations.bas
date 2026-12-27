Attribute VB_Name = "DAWNCitations"
Option Explicit
Option Compare Binary

' Optional, manually invoked Word desktop macros. Import into a working
' copy of the exported document. No event handlers or external services.

Private Function EditableCopy() As Boolean
    If Documents.Count = 0 Then Exit Function
    If Not (ActiveDocument Is ThisDocument) Then Exit Function
    If ActiveDocument.ReadOnly Then Exit Function
    If ActiveDocument.ProtectionType <> wdNoProtection Then Exit Function
    EditableCopy = True
End Function

Private Function IsDawnTag(ByVal sourceTag As String) As Boolean
    Dim digits As String
    If Left$(sourceTag, 4) <> "DAWN" Then Exit Function
    digits = Mid$(sourceTag, 5)
    If Len(digits) = 0 Or Len(digits) > 9 Then Exit Function
    If Left$(digits, 1) = "0" Then Exit Function
    If digits Like "*[!0-9]*" Then Exit Function
    IsDawnTag = True
End Function

Private Function SourceTitle(ByVal entry As Word.Source) As String
    On Error GoTo Missing
    SourceTitle = entry.Field("Title")
    Exit Function
Missing:
    SourceTitle = ""
End Function

Private Function HasSource(ByVal sourceTag As String) As Boolean
    Dim entry As Word.Source
    If Not IsDawnTag(sourceTag) Then Exit Function
    For Each entry In ActiveDocument.Bibliography.Sources
        If entry.Tag = sourceTag Then
            HasSource = True
            Exit Function
        End If
    Next entry
End Function

Private Function ChooseSource() As String
    Dim query As String, sourceTag As String, title As String
    Dim entry As Word.Source
    Dim answer As VbMsgBoxResult
    query = Trim$(InputBox("Enter an exact DAWN tag or part of a title.", "DAWN citations"))
    If Len(query) = 0 Then Exit Function
    For Each entry In ActiveDocument.Bibliography.Sources
        sourceTag = entry.Tag
        If IsDawnTag(sourceTag) Then
            title = SourceTitle(entry)
            If UCase$(query) = sourceTag Or InStr(1, title, query, vbTextCompare) > 0 Then
                answer = MsgBox(sourceTag & vbCrLf & Left$(title, 600) & vbCrLf & vbCrLf & _
                    "Insert this citation? Choose No for the next match.", _
                    vbYesNoCancel Or vbQuestion Or vbDefaultButton3, "DAWN citations")
                If answer = vbCancel Then Exit Function
                If answer = vbYes Then
                    ChooseSource = sourceTag
                    Exit Function
                End If
            End If
        End If
    Next entry
    MsgBox "No further matching sources in this document.", vbInformation
End Function

Private Function AtTextCursor() As Boolean
    If Not EditableCopy() Then Exit Function
    If Selection.Type <> wdSelectionIP Then Exit Function
    If Selection.StoryType <> wdMainTextStory Then Exit Function
    If Selection.Start <> Selection.End Then Exit Function
    If Selection.Information(wdInFieldCode) Then Exit Function
    If Selection.Information(wdInFieldResult) Then Exit Function
    AtTextCursor = True
End Function

Public Sub DAWNInsertCitation()
    Dim position As Word.Range, added As Word.Field
    Dim sourceTag As String
    On Error GoTo Failed
    If Not AtTextCursor() Then
        MsgBox "Use the editable copy containing this module. Place the cursor in body text without selecting anything.", vbInformation
        Exit Sub
    End If
    Set position = Selection.Range.Duplicate
    sourceTag = ChooseSource()
    If Len(sourceTag) = 0 Then Exit Sub
    If Not AtTextCursor() Then Exit Sub
    If position.Start <> position.End Or position.Start <> Selection.Start Then Exit Sub
    If Not HasSource(sourceTag) Then Exit Sub
    Set added = ActiveDocument.Fields.Add(Range:=position, Type:=wdFieldCitation, _
        Text:=sourceTag, PreserveFormatting:=False)
    If Not added.Update Then MsgBox "Field inserted. Check its result in Word.", vbExclamation
    Exit Sub
Failed:
    MsgBox "Insertion stopped. Check the cursor and field before retrying.", vbExclamation
End Sub

' Accept only the native field forms exported by DAWN or inserted above.
' Every tag in a multi-source cluster must belong to this document.
Private Function AllowedCitation(ByVal fieldCode As String) As Boolean
    Dim words() As String
    Dim i As Long
    words = Split(Trim$(Replace(fieldCode, vbTab, " ")), " ")
    If UBound(words) < 1 Then Exit Function
    If words(0) <> "CITATION" Then Exit Function
    If Not HasSource(words(1)) Then Exit Function
    i = 2
    Do While i <= UBound(words)
        If words(i) <> "\m" Then Exit Function
        If i + 1 > UBound(words) Then Exit Function
        If Not HasSource(words(i + 1)) Then Exit Function
        i = i + 2
    Loop
    AllowedCitation = True
End Function

Private Function CanUpdate(ByVal item As Word.Field, ByVal kind As WdFieldType) As Boolean
    If item.Type <> kind Or item.Locked Then Exit Function
    If item.Code.StoryType <> wdMainTextStory Then Exit Function
    If item.Code.Fields.Count <> 0 Or item.Result.Fields.Count <> 0 Then Exit Function
    Select Case kind
        Case wdFieldCitation
            CanUpdate = AllowedCitation(item.Code.Text)
        Case wdFieldBibliography
            CanUpdate = (Trim$(item.Code.Text) = "BIBLIOGRAPHY")
    End Select
End Function

Public Sub DAWNRefreshCitations()
    Dim pass As Long, i As Long, kind As WdFieldType
    Dim updated As Long, failedCount As Long
    Dim entry As Word.Source, item As Word.Field
    Dim available As Boolean
    On Error GoTo Failed
    If Not EditableCopy() Then
        MsgBox "Open the editable document copy containing this module.", vbInformation
        Exit Sub
    End If
    For Each entry In ActiveDocument.Bibliography.Sources
        If IsDawnTag(entry.Tag) Then
            available = True
            Exit For
        End If
    Next entry
    If Not available Then
        MsgBox "No DAWN sources in this document.", vbInformation
        Exit Sub
    End If
    If MsgBox("Refresh DAWN citations and plain bibliography fields in this document? " & _
        "Word will use its own style. The bibliography may include other cited sources.", _
        vbYesNo Or vbQuestion Or vbDefaultButton2, "DAWN citations") <> vbYes Then Exit Sub
    For pass = 1 To 2
        If pass = 1 Then
            kind = wdFieldCitation
        Else
            kind = wdFieldBibliography
        End If
        For i = ActiveDocument.Fields.Count To 1 Step -1
            If Not EditableCopy() Then Exit Sub
            Set item = ActiveDocument.Fields(i)
            If CanUpdate(item, kind) Then
                If item.Update Then
                    updated = updated + 1
                Else
                    failedCount = failedCount + 1
                End If
            End If
        Next i
    Next pass
    MsgBox "Updated: " & updated & ". Failed: " & failedCount & ".", vbInformation
    Exit Sub
Failed:
    MsgBox "Refresh stopped. Fields already updated: " & updated & ". Review the document.", vbExclamation
End Sub
